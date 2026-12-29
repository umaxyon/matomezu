// MCP Apps で読む静的な画面。会話の情報や画面の鍵は埋め込まない。
import { globSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"

export async function buildPanel(out: string) {
  // 郵便などの送り手の顔は、別のファイルを読みに行けない画面にも持たせる。
  const faces: Record<string, string> = {}
  const root = "web/src/plugins/base/files"
  for (const file of globSync("birds/*/face{,-mask}.png", { cwd: root })) {
    faces[`files/base/${file.replaceAll("\\", "/")}`] =
      `data:image/png;base64,${readFileSync(join(root, file)).toString("base64")}`
  }
  const result = await Bun.build({
    entrypoints: ["web/src/main.tsx"],
    target: "browser",
    minify: true,
    define: {
      MATOMEZU_PANEL: "true",
      MATOMEZU_PANEL_FILES: JSON.stringify(faces),
      "process.env.NODE_ENV": '"production"',
    },
    splitting: false,
  })
  if (!result.success) throw new AggregateError(result.logs, "panel build failed")
  let js = "",
    css = ""
  for (const file of result.outputs) {
    if (file.path.endsWith(".js")) js = await file.text()
    if (file.path.endsWith(".css")) css = await file.text()
  }
  if (!js || !css) throw new Error("panel files missing")
  for (const file of result.outputs) {
    if (!/\.(png|svg)$/.test(file.path)) continue
    const data =
      "data:" +
      (file.path.endsWith(".svg") ? "image/svg+xml" : "image/png") +
      ";base64," +
      Buffer.from(await file.arrayBuffer()).toString("base64")
    const src = `./${basename(file.path)}`
    js = js.replaceAll(src, data)
    css = css.replaceAll(src, data)
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css.replace(/<\/style/gi, "<\\/style")}body[hidden]{display:none!important}</style></head><body hidden><div id="root"></div><script type="module">${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`
  await Bun.write(join(out, "panel.html"), html)
}
