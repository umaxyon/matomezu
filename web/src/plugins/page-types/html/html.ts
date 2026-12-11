// HTML のページのタイプ: ページ 1 つが HTML の文書 1 つで、原文はページのフィールド html に文字列のまま持つ。紙に置けるアイテムは無い。
// AI 書きのタイプ（base の aiWritten）: AI だけが作り、中身を書く。画面に書く部品は無く、読むだけ。原文は base の page-update で、丸ごとか 1 か所の置き換えで変える。
// プレゼンテーション（html）はステージに紙を置かず、ビューがページの紙の幅で文書を描き、下へいくらでも伸びて、ふつうにスクロールする（ミニマップと拡大縮小は、スクロールする所で使う）。どのページもいつも可変ページで、下へ増やす。
// 描くのはスクリプトを動かさない枠の中で、外から物を読み込まない（view/frame.tsx）。道具は base の選択と鳥の組。見た目の設定は紙の色だけ

import { z } from "zod"
import {
  DOCUMENT_THEME_TYPE,
  NOT_DRAWN,
  PAGE_PAPER_COLOR,
  PAPER_IDS,
  parseHtml,
  visibleTextOf,
  wholeTextFields,
} from "../../base"
import { SCREEN_EXAMPLE, STATUS_REPORT_EXAMPLE } from "./examples"
import { kit } from "./kit"

// 原文の説明（AI 向け）
const HTML_FIELD =
  "The page's document, in HTML (a whole document or just the body). It is drawn as wide as the page's paper (A4 portrait: 794px) and grows down as long as it is. " +
  "No scripts run, and nothing is loaded from outside: script, iframe, object, embed, link, meta, base and form elements and on… attributes are dropped. " +
  "Put the CSS in style elements or attributes, and pictures as inline SVG or data: images. Links to http, https and mailto open in a new tab, and #… links go to that place in the document. " +
  "When printed, it is cut into sheets between lines; CSS break-before / break-after: page starts a new sheet there, and break-inside: avoid keeps an element on one sheet when it fits"

// ビューが描いた文書のミニマップの絵を置く名前（base の useDrawnMinimap）
export const HTML_DRAWN = kit.name("document")

// HTML のプレゼンテーション: ステージに紙を置かず、スクロールする所（base の scrollSurface）でミニマップと拡大縮小を使う。
// ミニマップの絵は、ビューが描いた文書のブロックを測って置いた物（描く前は何も描かない）。
// 探せる（base の検索）: 探すのは描いた文書の見える字（head と style の中は除く。検索単位は 1 つ）。置き換えはしない（AI 書きのタイプ）
export const HTML_PRESENTATION = kit.definePresentation({
  id: "html",
  paper: false,
  scrollSurface: true,
  minimap: (_catalog, _page, on) => {
    const drawn = on.drawn(HTML_DRAWN)
    return drawn === NOT_DRAWN ? [] : drawn
  },
  search: { piecesOf: page => [{ piece: "html", text: visibleTextOf(parseHtml(htmlOf(page))).text, marks: "none" }] },
})

// ビューが開く右クリックのメニュー（このプラグインの ui で core/catalog.ts に書き足す）
export const PAGE_CONTEXT = kit.name("page-context")

// 最後に読んだ原文と、見える字（スパンの名前は開いているページが変わるたびに引くので、同じ原文を読み直さない）
let lastRead: { html: string; visible: { text: string; at: readonly number[] } } | null = null
const visibleOf = (html: string) => {
  if (lastRead?.html !== html) lastRead = { html, visible: visibleTextOf(parseHtml(html)) }
  return lastRead.visible
}

// 原文の [start, end) にある見える字（字ごとの原文の位置で選ぶ）
function visibleIn(html: string, start: number, end: number): string {
  const { text, at } = visibleOf(html)
  let out = ""
  for (const [i, from] of at.entries()) if (start <= from && from < end) out += text[i] ?? ""
  return out
}

// ページの原文（無ければ空）
export const htmlOf = (page: object): string => ("html" in page && typeof page.html === "string" ? page.html : "")

export const HTML = kit.definePageType({
  id: "html",
  version: 1,
  title: "HTML",
  aiWritten: true, // AI だけが作り、中身を書く（base の拡張ポイント）
  examples: [STATUS_REPORT_EXAMPLE, SCREEN_EXAMPLE],
  duplicatesPages: true, // ページの中の物は id を指す項目を持たないので、ページを複製できる
  grouping: "none",
  pageFieldsInput: wholeTextFields("html", "The page's whole document, in HTML, replacing what is there"),
  grow: { always: { up: false, down: true, left: false, right: false } }, // いつも可変ページで、下へ増やす（base の拡張ポイント）
  paper: {
    allowed: PAPER_IDS,
    default: "@matomezu/base:a4",
    orientation: "portrait",
  },
  fields: { html: z.string().describe(HTML_FIELD).optional() }, // 無ければ空の文書
  annotations: { texts: ["html"] }, // 原文の字の所（スパン）にもアノテーションを付けられる（鳥の道具で描いた字を選ぶ）
  spanLabelOf: (page, span) => visibleIn(htmlOf(page), span.start, span.end), // スパンの名前は描いた文書に見える字（base の拡張ポイント）
  items: { allowed: [] },
  actions: {},
  theme: "@matomezu/base:standard",
  themeTypes: [DOCUMENT_THEME_TYPE], // 使えるテーマのテーマタイプ（設定には出さず、紙の色の地になる）
  presentation: HTML_PRESENTATION.id,
  tools: "@matomezu/base:select-bird",
  tokens: [],
  settings: [PAGE_PAPER_COLOR.id],
})
