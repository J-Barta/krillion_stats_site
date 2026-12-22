import { readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

const dataDirectory = join(process.cwd(), "public", "data")
const entries = await readdir(dataDirectory, { withFileTypes: true })

const folders = await Promise.all(
  entries
    .filter((entry) => entry.isDirectory())
    .map(async (folder) => {
      const files = (await readdir(join(dataDirectory, folder.name)))
        .filter((file) => file.toLowerCase().endsWith(".csv"))
        .sort()

      return {
        name: folder.name,
        files,
      }
    }),
)

folders.sort((a, b) => b.name.localeCompare(a.name))

await writeFile(
  join(dataDirectory, "manifest.json"),
  `${JSON.stringify({ folders }, null, 2)}\n`,
)

console.log(`Generated manifest.json with ${folders.length} folders`)
