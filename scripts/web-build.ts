// 画面のビルドのコマンド: 画面（web/index.html）と、base が画面とは別の処理の流れで使う Web Worker の入口を、out に組む。
// Worker の出力は入口の名前のまま（markdown-parse-worker.js。base の use-markdown-document.tsx が名前で引く）。
// package.json の build・scripts/dev.ts・e2e（scripts/e2e-build.ts と速さを測る playwright の設定）が使う。bun scripts/web-build.ts <out> [--production] でも組める
// （組んだあと、base が配るファイルも写す: copyBaseFiles）
import { cpSync } from "node:fs"
import { join } from "node:path"

export const WEB_ENTRIES = ["web/index.html", "web/src/plugins/base/markdown/markdown-parse-worker.ts"]

export const webBuild = (out: string, mode: "production" | "development") => [
  "bun",
  "build",
  ...WEB_ENTRIES,
  "--outdir",
  out,
  "--entry-naming",
  "[name].[ext]",
  ...(mode === "production" ? ["--production"] : []),
]

// base が配るファイルのソース（鳥の種類の絵の組。scripts/birds.ts が書き出す）。画面の隣の files/base/ に写す（host-client/plugin-files.ts が読む所）
export const BASE_FILES = "web/src/plugins/base/files"

export const copyBaseFiles = (out: string) => cpSync(BASE_FILES, join(out, "files/base"), { recursive: true })

if (import.meta.main) {
  const [out, flag] = process.argv.slice(2)
  if (!out) throw new Error("usage: bun scripts/web-build.ts <out> [--production]")
  const command = webBuild(out, flag === "--production" ? "production" : "development")
  if (process.env.MATOMEZU_WEB_METAFILE) command.push(`--metafile=${process.env.MATOMEZU_WEB_METAFILE}`)
  const built = await Bun.spawn(command, {
    stdout: "inherit",
    stderr: "inherit",
  }).exited
  if (built === 0) copyBaseFiles(out)
  process.exit(built)
}
