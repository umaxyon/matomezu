// 図面のページのタイプ: ページを持ち、ページごとに紙を置き、紙の上にアイテム（形と、形どうしを結ぶ線）を置く。見た目（テーマと紙の色）は base の設定の項目で変えられる
import { BACKGROUND_PRINT, DIAGRAM_THEME_TYPE, PAGE_PAPER_COLOR, PAGE_THEME, PAPER_IDS } from "../../base"
import { SYSTEM_EXAMPLE } from "./examples"
import { kit } from "./kit"

// ツールボックスに出す順: 内包ボックス・リスト・データ・シェイプ（シェイプパネルに並ぶ）、線
const ITEMS = [
  "@matomezu/box:shape-nest-box",
  "@matomezu/list:shape-list",
  "@matomezu/data:shape-data",
  "@matomezu/art:shape-person",
  "@matomezu/art:shape-db",
  "@matomezu/art:shape-server",
  "@matomezu/art:shape-pc",
  "@matomezu/art:shape-factory",
  "@matomezu/art:shape-document",
  "@matomezu/art:shape-trash",
  "@matomezu/art:shape-robot",
  "@matomezu/art:shape-cat",
  "@matomezu/art:shape-heart",
  "@matomezu/art:shape-bulb",
  "@matomezu/art:shape-dog",
  "@matomezu/art:shape-forest",
  "@matomezu/art:shape-house",
  "@matomezu/art:shape-family",
  "@matomezu/art:shape-key",
  "@matomezu/art:shape-lock",
  "@matomezu/art:shape-magnifier",
  "@matomezu/art:shape-check",
  "@matomezu/art:shape-clock",
  "@matomezu/art:shape-gear",
  "@matomezu/art:shape-star",
  "@matomezu/art:shape-caution",
  "@matomezu/art:shape-mail",
  "@matomezu/art:shape-calendar",
  "@matomezu/art:shape-flag",
  "@matomezu/art:shape-dynamite",
  "@matomezu/art:shape-trumpet",
  "@matomezu/art:shape-footprints",
  "@matomezu/scrap:shape-scrap-box",
  "@matomezu/line:connector-line",
] as const

// 背景で中身ごと拡大して描く形（シェイプとアート）。置いたときは等倍で、角のつまみで中身ごと拡大する
const SCALED_ITEMS = [
  "@matomezu/shape:shape-rounded",
  "@matomezu/shape:shape-diamond",
  "@matomezu/shape:shape-parallelogram",
  "@matomezu/shape:shape-parallelogram-reversed",
  "@matomezu/shape:shape-trapezoid",
  "@matomezu/shape:shape-trapezoid-reversed",
  "@matomezu/shape:shape-hexagon",
  "@matomezu/shape:shape-circle",
  "@matomezu/art:shape-person",
  "@matomezu/art:shape-db",
  "@matomezu/art:shape-server",
  "@matomezu/art:shape-pc",
  "@matomezu/art:shape-factory",
  "@matomezu/art:shape-document",
  "@matomezu/art:shape-trash",
  "@matomezu/art:shape-robot",
  "@matomezu/art:shape-cat",
  "@matomezu/art:shape-heart",
  "@matomezu/art:shape-bulb",
  "@matomezu/art:shape-dog",
  "@matomezu/art:shape-forest",
  "@matomezu/art:shape-house",
  "@matomezu/art:shape-family",
  "@matomezu/art:shape-key",
  "@matomezu/art:shape-lock",
  "@matomezu/art:shape-magnifier",
  "@matomezu/art:shape-check",
  "@matomezu/art:shape-clock",
  "@matomezu/art:shape-gear",
  "@matomezu/art:shape-star",
  "@matomezu/art:shape-caution",
  "@matomezu/art:shape-mail",
  "@matomezu/art:shape-calendar",
  "@matomezu/art:shape-flag",
  "@matomezu/art:shape-dynamite",
  "@matomezu/art:shape-trumpet",
  "@matomezu/art:shape-footprints",
] as const
// 背景に置く形（ページの slide。背景編集モードで置く。ケイパビリティ on-slide を持つ形: 描画シェイプ・スクラップボックス・シェイプ・アート）
const BACKGROUND_ITEMS = [
  "@matomezu/slide:slide-text",
  "@matomezu/slide:slide-free-line",
  "@matomezu/slide:slide-line",
  "@matomezu/slide:slide-ellipse",
  "@matomezu/slide:slide-rectangle",
  "@matomezu/scrap:shape-scrap-box",
  ...SCALED_ITEMS,
] as const

export const DRAWING = kit.definePageType({
  id: "drawing",
  version: 1,
  title: "Drawing",
  examples: [SYSTEM_EXAMPLE],
  duplicatesPages: true, // 中の id を指す項目は、線の両端（写しが付け替える）と、survivesRenewedIds: false の形（その形のあるページは複製を断る）だけ
  grouping: "none",
  grow: { choices: ["right-down", "right", "down", "all"] }, // 可変ページの増やす向き（base の拡張ポイント）
  paper: {
    allowed: PAPER_IDS,
    default: "@matomezu/base:a4",
    orientation: "landscape",
  },
  items: {
    allowed: ITEMS,
  },
  slide: {
    allowed: BACKGROUND_ITEMS,
    background: true,
    scaled: Object.fromEntries(SCALED_ITEMS.map(id => [id, 1])),
  },
  actions: {}, // 使うアクションは、選んだアイテム・プレゼンテーション・ページについて来る

  theme: "@matomezu/base:standard",
  themeTypes: [DIAGRAM_THEME_TYPE], // 使えるテーマのテーマタイプ
  presentation: "@matomezu/paper:paper",
  tokens: [],
  tools: "@matomezu/paper:paper",
  // ページの設定の項目: テーマ・紙の色・線の既定の通り方・背景の印刷（ページが値を持たなければ項目の既定）
  printCrossing: "ask", // 形は利用者が手で置くので、印刷区画をまたいだ形は印刷プレビューの前に直してもらう
  settings: [PAGE_THEME.id, PAGE_PAPER_COLOR.id, "@matomezu/line:line-route", BACKGROUND_PRINT.id],
})
