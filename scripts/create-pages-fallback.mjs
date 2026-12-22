import { copyFile } from "node:fs/promises"

await copyFile("build/client/index.html", "build/client/404.html")
