// 画面のビルドのコマンド: 画面（web/index.html）と、base が画面とは別の処理の流れで使う Web Worker の入口を、out に組む。
// Worker の出力は入口の名前のまま（markdown-parse-worker.js。base の use-markdown-document.tsx が名前で引く）。
// package.json の build・scripts/dev.ts・e2e（scripts/e2e-build.ts と速さを測る playwright の設定）が使う。bun scripts/web-build.ts <out> [--production] でも組める
// （組んだあと、ビルトインプラグインが配るファイルも写す: copyPluginFiles）

import { cpSync, globSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { buildPanel } from "./panel-build"

export const WEB_ENTRIES = ["web/index.html", "web/src/plugins/base/markdown/markdown-parse-worker.ts"]

export const webBuild = (out: string, mode: "production" | "development") => [
  "bun",
  "build",
  ...WEB_ENTRIES,
  "--outdir",
  out,
  "--entry-naming",
  "[name].[ext]",
  // 使うときに読み込む物（言語ごとの訳）を、別のファイルに分ける
  "--splitting",
  ...(mode === "production" ? ["--production"] : []),
]

// ビルトインプラグインの配るファイルを画面の隣の files/<名前>/ に写す。
export function copyPluginFiles(out: string) {
  for (const dir of globSync(["web/src/plugins/*/files", "web/src/plugins/*/*/files"])) {
    cpSync(dir, join(out, "files", basename(dirname(dir))), { recursive: true })
  }
}

if (import.meta.main) {
  const [out, flag] = process.argv.slice(2)
  if (!out) throw new Error("usage: bun scripts/web-build.ts <out> [--production]")
  const command = webBuild(out, flag === "--production" ? "production" : "development")
  if (process.env.MATOMEZU_WEB_METAFILE) command.push(`--metafile=${process.env.MATOMEZU_WEB_METAFILE}`)
  const built = await Bun.spawn(command, {
    stdout: "inherit",
    stderr: "inherit",
  }).exited
  if (built === 0) {
    copyPluginFiles(out)
    await buildPanel(out)
  }
  process.exit(built)
}
