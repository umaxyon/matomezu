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
import { buildWeb } from "./web-build"

rmSync("e2e/.dist", { recursive: true, force: true })
const web = await buildWeb("e2e/.dist", "production")
if (web !== 0) process.exit(web)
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
