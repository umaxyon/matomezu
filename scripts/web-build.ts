// 画面のビルドのコマンド: 画面（web/index.html）と、base が画面とは別の処理の流れで使う Web Worker の入口を、out に組む。
// Worker の出力は入口の名前のまま（markdown-parse-worker.js。base の use-markdown-document.tsx が名前で引く）。
// 組んだあとに画面の隣へ置く物（ビルトインプラグインが配るファイル・AI の会話の中の画面・フォント・絵文字）は shipFiles が置き、buildWeb が続けて行う。
// package.json の build は bun scripts/web-build.ts <out> [--production] で、e2e（scripts/e2e-build.ts）と描き方の指針を比べる道具（eval/drawing/tool/resident.ts）は buildWeb で組む。
// scripts/dev.ts は、ビルドを watch で動かすので webBuild と shipFiles を別々に使う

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
function copyPluginFiles(out: string) {
  for (const dir of globSync(["web/src/plugins/*/files", "web/src/plugins/*/*/files"])) {
    cpSync(dir, join(out, "files", basename(dirname(dir))), { recursive: true })
  }
}

// 組んだ画面 out の隣に置く物を置く。終了コードを返す（0 でなければ、そこで止めている）
export async function shipFiles(out: string, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  copyPluginFiles(out)
  await buildPanel(out)
  const run = (...args: string[]) => Bun.spawn(["bun", ...args], { env, stdout: "inherit", stderr: "inherit" }).exited
  const fonts = await run("scripts/fonts.ts", "copy", join(out, "fonts"))
  return fonts !== 0 ? fonts : run("scripts/emoji.ts", "copy", out)
}

// 画面を out に組み、隣に置く物も置く。終了コードを返す
export async function buildWeb(out: string, mode: "production" | "development"): Promise<number> {
  const command = webBuild(out, mode)
  if (process.env.MATOMEZU_WEB_METAFILE) command.push(`--metafile=${process.env.MATOMEZU_WEB_METAFILE}`)
  const built = await Bun.spawn(command, { stdout: "inherit", stderr: "inherit" }).exited
  return built !== 0 ? built : shipFiles(out)
}

if (import.meta.main) {
  const [out, flag] = process.argv.slice(2)
  if (!out) throw new Error("usage: bun scripts/web-build.ts <out> [--production]")
  process.exit(await buildWeb(out, flag === "--production" ? "production" : "development"))
}
