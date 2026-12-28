#!/usr/bin/env python3
"""
Download Krillion answer popularity data and maintain one historical CSV
per prompt.

Each CSV has:
    answer, question, points, <timestamp 1>, <timestamp 2>, ...

The question is stored once in a metadata row; point assignments are stored
with their corresponding answers, separately from timestamped count columns.

Usage:
    python krillion_history.py
    python krillion_history.py --date 2026-11-12
    python krillion_history.py --output-dir ./my_data
"""

import argparse
import csv
import json
import os
import tempfile
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


API_URL = "https://krillion.io/api/answer-popularity"
REVEAL_API_URL = "https://krillion.io/api/reveal"
TODAY_API_URL = "https://krillion.io/api/today"
PUSHBULLET_SECRETS_PATH = Path(__file__).with_name("pushbullet_secrets.json")
PUSHBULLET_PUSH_URL = "https://api.pushbullet.com/v2/pushes"


def load_pushbullet_api_key(secrets_path: Path = PUSHBULLET_SECRETS_PATH) -> str:
    """Load the Pushbullet API key from the ignored local secrets file."""
    if not secrets_path.exists():
        return ""

    try:
        with secrets_path.open("r", encoding="utf-8") as file:
            secrets = json.load(file)
    except (OSError, json.JSONDecodeError) as exc:
        print(f"Warning: could not read Pushbullet secrets: {exc}")
        return ""

    api_key = secrets.get("pushbullet_api_key") if isinstance(secrets, dict) else ""
    return api_key.strip() if isinstance(api_key, str) else ""


def send_pushbullet(
    title: str,
    body: str,
    api_key: str | None = None,
) -> bool:
    """Send a Pushbullet note; notification failures must not abort data collection."""
    key = load_pushbullet_api_key() if api_key is None else api_key
    if not key:
        print("Warning: Pushbullet API key is missing; notification skipped.")
        return False

    request = Request(
        PUSHBULLET_PUSH_URL,
        data=json.dumps({
            "type": "note",
            "title": title,
            "body": body,
        }).encode("utf-8"),
        headers={
            "Access-Token": key,
            "Content-Type": "application/json",
            "User-Agent": "KrillionPopularityHistory/1.0",
        },
        method="POST",
    )

    try:
        with urlopen(request, timeout=30) as response:
            response.read()
    except (HTTPError, URLError, OSError) as exc:
        print(f"Warning: Pushbullet notification failed: {exc}")
        return False

    return True


def fetch_json(url: str, endpoint_name: str) -> dict:
    """Fetch and decode a JSON API response."""
    request = Request(
        url,
        headers={"User-Agent": "KrillionPopularityHistory/1.0"},
    )

    try:
        with urlopen(request, timeout=30) as response:
            data = json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        raise RuntimeError(
            f"{endpoint_name} API returned HTTP {exc.code}: {exc.reason}... {request.full_url}"
        ) from exc
    except URLError as exc:
        raise RuntimeError(
            f"Could not reach the {endpoint_name} API: {exc.reason}"
        ) from exc
    except json.JSONDecodeError as exc:
        raise RuntimeError(
            f"The {endpoint_name} API returned invalid JSON."
        ) from exc

    if not isinstance(data, dict):
        raise RuntimeError(f"Unexpected {endpoint_name} API response.")
    return data


def fetch_data(requested_date: str) -> dict:
    """Fetch and validate the answer-popularity response."""
    url = f"{API_URL}?{urlencode({'date': requested_date})}"
    data = fetch_json(url, "Answer popularity")
    if not isinstance(data, dict) or not isinstance(data.get("prompts"), dict):
        raise RuntimeError("Unexpected API response: missing 'prompts' object.")

    return data


def fetch_reveal_data(requested_date: str) -> dict:
    """Fetch question text and answer point values keyed by prompt ID."""
    url = f"{REVEAL_API_URL}?{urlencode({'date': requested_date})}"
    data = fetch_json(url, "Reveal")
    prompts = data.get("prompts")
    if not isinstance(prompts, list):
        raise RuntimeError("Unexpected reveal API response: missing 'prompts' list.")

    result = {}
    for prompt in prompts:
        if (
            not isinstance(prompt, dict)
            or not isinstance(prompt.get("id"), str)
            or not isinstance(prompt.get("text"), str)
            or not isinstance(prompt.get("answers"), list)
        ):
            raise RuntimeError("Unexpected prompt format in reveal API response.")

        answer_points = {}
        for entry in prompt["answers"]:
            if (
                not isinstance(entry, dict)
                or not isinstance(entry.get("answer"), str)
                or isinstance(entry.get("score"), bool)
                or not isinstance(entry.get("score"), (int, float))
            ):
                raise RuntimeError(
                    f"Unexpected answer format for reveal prompt {prompt['id']}."
                )
            answer_points[entry["answer"]] = entry["score"]

        result[prompt["id"]] = {
            "question": prompt["text"],
            "answer_points": answer_points,
        }

    return result


def fetch_today_questions() -> dict[str, str]:
    """Fetch current prompt question text keyed by prompt ID."""
    data = fetch_json(TODAY_API_URL, "Today")
    prompts = data.get("prompts")
    if not isinstance(prompts, list):
        raise RuntimeError("Unexpected today API response: missing 'prompts' list.")

    questions = {}
    for prompt in prompts:
        if (
            not isinstance(prompt, dict)
            or not isinstance(prompt.get("id"), str)
            or not isinstance(prompt.get("text"), str)
        ):
            raise RuntimeError("Unexpected prompt format in today API response.")
        questions[prompt["id"]] = prompt["text"]

    return questions


def read_existing_csv(path: Path):
    """Return existing answer rows and timestamp columns from a prompt CSV."""
    if not path.exists():
        return {}, [], ""

    with path.open("r", newline="", encoding="utf-8-sig") as file:
        reader = csv.DictReader(file)

        if not reader.fieldnames or reader.fieldnames[0] != "answer":
            raise RuntimeError(f"Unexpected CSV format in {path}")

        timestamps = [
            column
            for column in reader.fieldnames[1:]
            if column not in ("question", "points")
        ]
        rows = {}
        question = ""

        for row in reader:
            answer = row.get("answer")
            if answer:
                rows[answer] = {
                    "points": row.get("points", ""),
                    **{timestamp: row.get(timestamp, "") for timestamp in timestamps},
                }
            elif row.get("question"):
                question = row["question"]

    return rows, timestamps, question


def write_csv(path: Path, rows: dict, timestamps: list[str], question: str):
    """Write a CSV safely, replacing the old file only after success."""
    path.parent.mkdir(parents=True, exist_ok=True)

    fd, temp_name = tempfile.mkstemp(
        prefix=f".{path.stem}_",
        suffix=".tmp",
        dir=path.parent,
        text=True,
    )

    try:
        with os.fdopen(fd, "w", newline="", encoding="utf-8") as file:
            writer = csv.writer(file)
            writer.writerow(["answer", "question", "points", *timestamps])
            writer.writerow(["", question, "", *("" for _ in timestamps)])

            for answer in sorted(rows, key=str.casefold):
                writer.writerow([
                    answer,
                    "",
                    rows[answer].get("points", ""),
                    *[rows[answer].get(timestamp, "") for timestamp in timestamps],
                ])

        os.replace(temp_name, path)
    except Exception:
        if os.path.exists(temp_name):
            os.remove(temp_name)
        raise


def save_prompt(
    prompt_id: str,
    answers: dict,
    timestamp: str,
    output_dir: Path,
    question: str | None,
    answer_points: dict | None,
):
    """Merge a snapshot and current reveal metadata into a prompt CSV."""
    path = output_dir / f"{prompt_id}.csv"
    rows, timestamps, existing_question = read_existing_csv(path)

    # Add the timestamp if this is a new snapshot.
    # If it already exists, overwrite that snapshot's values.
    if timestamp not in timestamps:
        timestamps.append(timestamp)

    # Refresh point metadata without adding a column per snapshot.
    if answer_points is not None:
        for row in rows.values():
            row["points"] = ""

        for answer, points in answer_points.items():
            row = rows.setdefault(answer, {})
            row["points"] = points

    # Add snapshot answers that are not present in the reveal metadata.
    for answer in answers:
        rows.setdefault(answer, {})
        if answer_points is not None and answer in answer_points:
            rows[answer]["points"] = answer_points[answer]

    # Store this snapshot's count for every answer returned by the API.
    for answer, count in answers.items():
        rows[answer][timestamp] = count

    write_csv(path, rows, timestamps, existing_question if question is None else question)
    print(f"Updated {path} ({len(rows)} answers, {len(timestamps)} snapshots)")


def main():
    parser = argparse.ArgumentParser(
        description="Save Krillion answer popularity snapshots to CSV files."
    )
    parser.add_argument(
        "--date",
        default=datetime.now(ZoneInfo("America/New_York")).date().isoformat(),
        help="API date in YYYY-MM-DD format (defaults to today's local date).",
    )
    parser.add_argument(
        "--output-dir",
        default="public/data",
        help="Directory for the per-prompt CSV files.",
    )
    parser.add_argument(
        "--test-pushbullet",
        action="store_true",
        help="Send a test Pushbullet notification and exit.",
    )
    args = parser.parse_args()

    if args.test_pushbullet:
        api_key = load_pushbullet_api_key()
        if not api_key:
            raise SystemExit(
                "Error: Pushbullet API key is missing. Add it to "
                f"{PUSHBULLET_SECRETS_PATH}."
            )

        sent = send_pushbullet(
            "Krillion history Pushbullet test",
            "This is a test notification from krillion_history.py.",
            api_key=api_key,
        )
        if sent:
            print("Sent Pushbullet test notification.")
            return
        raise SystemExit("Error: Pushbullet test notification failed.")

    try:
        # Validate the date before making the request.
        date.fromisoformat(args.date)

        data = fetch_data(args.date)
        try:
            today_questions = fetch_today_questions()
        except (RuntimeError, OSError, UnicodeDecodeError) as exc:
            print(f"Warning: {exc}; continuing without today's questions.")
            send_pushbullet(
                "Krillion today's questions unavailable",
                f"Could not fetch today's questions for {args.date}: {exc}",
            )
            today_questions = {}
        try:
            reveal_data = fetch_reveal_data(args.date)
        except (RuntimeError, OSError, UnicodeDecodeError) as exc:
            print(f"Warning: {exc}; continuing without Reveal metadata.")
            reveal_data = {}
        timestamp = data.get("asOf")

        if not timestamp:
            # Fallback if the API ever omits its snapshot timestamp.
            timestamp = datetime.now(timezone.utc).isoformat()

        output_dir = Path(args.output_dir) / args.date
        new_output_day = not output_dir.exists()

        print(f"API date: {data.get('date', args.date)}")
        print(f"Snapshot timestamp: {timestamp}")
        print(f"Prompts found: {len(data['prompts'])}")

        missing_reveals = sorted(set(data["prompts"]) - set(reveal_data))
        if missing_reveals:
            print(
                "Warning: Reveal metadata is missing prompt(s): "
                + ", ".join(missing_reveals)
                + "; continuing without metadata for those prompts."
            )

        for prompt_id, answers in data["prompts"].items():
            if not isinstance(answers, dict):
                print(f"Skipping {prompt_id}: unexpected data format")
                continue

            metadata = reveal_data.get(prompt_id)
            question = today_questions.get(prompt_id)
            if question is None and metadata:
                question = metadata["question"]
            save_prompt(
                prompt_id,
                answers,
                timestamp,
                output_dir,
                question,
                metadata["answer_points"] if metadata else None,
            )

        print("Finished.")

        if new_output_day:
            send_pushbullet(
                "Krillion history updated",
                f"Created new Krillion history data for {args.date}. "
                f"Prompts found: {len(data['prompts'])}.",
            )

    except (ValueError, RuntimeError, OSError) as exc:
        send_pushbullet(
            "Krillion history failed",
            f"Fatal failure for {args.date}: {exc}",
        )
        raise SystemExit(f"Error: {exc}") from exc


if __name__ == "__main__":
    main()
