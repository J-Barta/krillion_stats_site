import { readFile, readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

const parseCsvRows = (text) => {
  const rows = []
  let row = []
  let field = ""
  let inQuotes = false

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]

    if (character === '"') {
      if (inQuotes && text[index + 1] === '"') {
        field += '"'
        index += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (character === "," && !inQuotes) {
      row.push(field)
      field = ""
    } else if ((character === "\n" || character === "\r") && !inQuotes) {
      if (character === "\r" && text[index + 1] === "\n") {
        index += 1
      }
      row.push(field)
      if (row.some((value) => value.length > 0)) {
        rows.push(row)
      }
      row = []
      field = ""
    } else {
      field += character
    }
  }

  row.push(field)
  if (row.some((value) => value.length > 0)) {
    rows.push(row)
  }

  return rows
}

const dataDirectory = join(process.cwd(), "public", "data")
const entries = await readdir(dataDirectory, { withFileTypes: true })

const folders = await Promise.all(
  entries
    .filter((entry) => entry.isDirectory())
    .map(async (folder) => {
      const files = (await readdir(join(dataDirectory, folder.name)))
        .filter((file) => file.toLowerCase().endsWith(".csv"))
        .sort()

      const finalCounts = await Promise.all(
        Array.from({ length: 7 }, async (_, index) => {
          const fileName = `p${index + 1}.csv`
          if (!files.includes(fileName)) {
            return 0
          }

          const csv = await readFile(join(dataDirectory, folder.name, fileName), "utf8")
          const rows = parseCsvRows(csv)
          const timestampCount = Math.max(0, (rows[0]?.length ?? 3) - 3)

          if (timestampCount === 0) {
            return 0
          }

          return rows.slice(2).reduce((total, row) => {
            const finalValue = Number.parseInt(row[2 + timestampCount]?.trim() ?? "", 10)
            return total + (Number.isFinite(finalValue) ? finalValue : 0)
          }, 0)
        }),
      )

      return {
        name: folder.name,
        files,
        finalCounts,
      }
    }),
)

folders.sort((a, b) => b.name.localeCompare(a.name))

const now = new Date()

const json = {
  date: now,
  folders: folders,
}

await writeFile(
  join(dataDirectory, "manifest.json"),
  `${JSON.stringify(json, null, 2)}\n`,
)

console.log(`Generated manifest.json with ${folders.length} folders`)
