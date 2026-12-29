// e2e の前に 1 度だけ作る物: 本番向けにビルドした画面（e2e/.dist）と、テストの用意の口を入れた常駐の実行ファイル（ビルドタグ e2e。e2e/.matomezu）と、
// 字の幅を確かめる e2e が比べる core の幅の表（e2e/text-widths.ts の TEXT_WIDTHS_FILE。箱の本文の切り出しと、ページの字の字体で確かめる字）。
// bun scripts/e2e-build.ts（e2e/global-setup.ts が呼ぶ）

import { rmSync, writeFileSync } from "node:fs"
import {
  BODY_FONT,
  bodyPieces,
  PAGE_FONT_SAMPLES,
  PAGE_FONT_SIZE,
  PAGE_FONT_WEIGHTS,
  pageFontKey,
  TEXT_WIDTHS_FILE,
} from "../e2e/text-widths"
import { textWidth } from "../web/src/plugins/base"
import { goBuild } from "./go-build"
import { buildPanel } from "./panel-build"
import { copyPluginFiles, webBuild } from "./web-build"

const run = async (cmd: string[]) => {
  const code = await Bun.spawn(cmd, { stdout: "inherit", stderr: "inherit" }).exited
  if (code !== 0) process.exit(code)
}

rmSync("e2e/.dist", { recursive: true, force: true })
await run(webBuild("e2e/.dist", "production"))
copyPluginFiles("e2e/.dist")
await buildPanel("e2e/.dist")
await run(["bun", "scripts/fonts.ts", "copy", "e2e/.dist/fonts"])
await run(["bun", "scripts/emoji.ts", "copy", "e2e/.dist"])
const built = await goBuild({ out: "e2e/.matomezu", tags: ["e2e"] })
if (built !== 0) process.exit(built)
const pageFontWidths = PAGE_FONT_WEIGHTS.flatMap(weight =>
  PAGE_FONT_SAMPLES.map(t => [pageFontKey(weight, t), textWidth(t, { size: PAGE_FONT_SIZE, weight })] as const),
)
writeFileSync(
  TEXT_WIDTHS_FILE,
  JSON.stringify(
    Object.fromEntries([...bodyPieces().map(t => [t, textWidth(t, BODY_FONT)] as const), ...pageFontWidths]),
  ),
)
