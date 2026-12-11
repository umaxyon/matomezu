// マークダウンのページのタイプ: ページ 1 つが文書 1 つで、原文はページのフィールド text に Markdown の文字列のまま持つ。紙に置けるアイテムは無い。
// プレゼンテーション（markdown）はステージに紙を置かず、ビューが原文と描いた文書のペインを並べて、ふつうにスクロールする（ミニマップと拡大縮小は、描いた文書のペインをスクロールする所にして使う）。ページは紙を持ち（印刷で紙に切るときの幅と高さ）、
// どのページもいつも可変ページで、下へ増やす。ページ作成ダイアログと基本設定のダイアログは base の物。原文は base の page-update で、丸ごとか 1 か所の置き換えで変える。道具は base の選択と鳥の組。見た目（テーマと紙の色）は base の設定の項目で変えられ、描いた文書の色・字の大きさ・余白はテーマで差し替える（tokens.ts）

import { z } from "zod"
import {
  DOCUMENT_THEME_TYPE,
  MARKDOWN_DOCUMENT_TOKENS,
  type MarkdownDocument,
  NOT_DRAWN,
  PAGE_PAPER_COLOR,
  PAGE_THEME,
  PAPER_IDS,
  parseMarkdown,
  visibleTextIn,
} from "../../base"
import { MINUTES_EXAMPLE } from "./examples"
import { kit } from "./kit"
import { pageFieldsInput } from "./page-fields"
import { sourceEdit } from "./source-edit"
import { MARKDOWN_TOKENS } from "./tokens"

// ビューが描いた文書のミニマップの絵を置く名前（base の useDrawnMinimap）
export const MARKDOWN_DRAWN = kit.name("document")

// マークダウンのプレゼンテーション: ステージに紙を置かず、描いた文書のペインを見せている間は、それをスクロールする所（base の scrollSurface）にしてミニマップと拡大縮小を使う。
// ミニマップの絵は、ビューが描いた文書のブロックを測って置いた物（描く前は何も描かない）
// 印刷区画の数と切り方は、描いて測ってから決める（プレゼンテーションのビューの printMeasure。view/MarkdownPrint.tsx）
// 原文を探せる（base の検索）: 探すのはページの原文（検索単位はフィールド text の 1 つ）で、置き換えは base の page-update に、変わった所だけの find・replace で送る
// （ほかの変更と重ならない。原文が空なら丸ごと）
export const MARKDOWN_PRESENTATION = kit.definePresentation({
  id: "markdown",
  paper: false,
  scrollSurface: true,
  minimap: (_catalog, _page, on) => {
    const drawn = on.drawn(MARKDOWN_DRAWN)
    return drawn === NOT_DRAWN ? [] : drawn
  },
  search: {
    piecesOf: page => [{ piece: "text", text: sourceOf(page), marks: "none" }],
    replaceIn: (page, { after }) => {
      const before = sourceOf(page)
      const edit = sourceEdit(before, after, before)
      return {
        action: "@matomezu/base:page-update",
        args: { fields: edit.kind === "send" ? edit.fields : { text: after } },
      }
    },
  },
})

// ページの原文（無ければ空）
const sourceOf = (page: object): string => ("text" in page && typeof page.text === "string" ? page.text : "")

// 最後に読んだ原文と、読んだ形（スパンの名前は開いているページが変わるたびに引くので、同じ原文を読み直さない）
let lastRead: { text: string; doc: MarkdownDocument } | null = null
const readSource = (text: string): MarkdownDocument => {
  if (lastRead?.text !== text) lastRead = { text, doc: parseMarkdown(text) }
  return lastRead.doc
}

// ソースのペインのテキストFormが名乗るキーの範囲（その中で押したキーは、この範囲だけで引く）
export const SOURCE_KEY_SCOPE = kit.defineKeyScope({ id: "source", title: "Source", commandsFrom: "stage" })

// ビューが開く右クリックのメニュー: ペインのタブ（右クリックしたペインを受け取る）（このプラグインの ui で core/catalog.ts に書き足す）
export const PANE_CONTEXT = kit.name("pane-context")

export const MARKDOWN = kit.definePageType({
  id: "markdown",
  version: 1,
  title: "Markdown",
  examples: [MINUTES_EXAMPLE],
  duplicatesPages: true, // ページの中の物は id を指す項目を持たないので、ページを複製できる
  grouping: "none",
  pageFieldsInput, // 直すときは、原文を丸ごとか、1 か所だけ置き換えて受ける
  grow: { always: { up: false, down: true, left: false, right: false } }, // いつも可変ページで、下へ増やす（base の拡張ポイント）
  paper: {
    allowed: PAPER_IDS,
    default: "@matomezu/base:a4",
    orientation: "portrait",
  },
  fields: { text: z.string().describe("The page's document, in Markdown").optional() }, // 無ければ空の文書
  annotations: { texts: ["text"] }, // 原文の字の所（スパン）にもアノテーションを付けられる
  spanLabelOf: (page, span) => visibleTextIn(readSource(sourceOf(page)), span.start, span.end), // スパンの名前は描いた文書に見える字（base の拡張ポイント）
  items: { allowed: [] },
  actions: {},
  theme: "@matomezu/base:standard",
  themeTypes: [DOCUMENT_THEME_TYPE], // 使えるテーマのテーマタイプ
  presentation: MARKDOWN_PRESENTATION.id,
  tools: "@matomezu/base:select-bird",
  tokens: MARKDOWN_TOKENS, // ページの画面の見た目（tokens.ts）
  borrowedTokens: MARKDOWN_DOCUMENT_TOKENS.map(t => t.id), // 描いた文書の見た目（base が持つ）
  settings: [PAGE_THEME.id, PAGE_PAPER_COLOR.id],
})
