// 図面のページのタイプ: ページを持ち、ページごとに紙を置き、紙の上にアイテム（形と、形どうしを結ぶ線）を置く。見た目（テーマと紙の色）は base の設定の項目で変えられる
import { BACKGROUND_PRINT, DIAGRAM_THEME_TYPE, PAGE_PAPER_COLOR, PAGE_THEME, PAPER_IDS } from "../../base"
import { COMPARE_OPTIONS_EXAMPLE, SYSTEM_EXAMPLE, TALK_WITH_NUMBERS_EXAMPLE, USECASE_EXAMPLE } from "./examples"
import { CLASS_EXAMPLE, ER_EXAMPLE } from "./examples-class-er"
import { kit } from "./kit"

// ツールボックスに出す順: 内包ボックス・リスト・データ・注意書き・見出し・字の入る形・クラスの箱とテーブルの箱・シェイプ・星の段階評価（形・クラスとテーブルの箱・シェイプ・星の段階評価はシェイプパネルに並ぶ）、線
const ITEMS = [
  "@matomezu/box:shape-nest-box",
  "@matomezu/list:shape-list",
  "@matomezu/data:shape-data",
  "@matomezu/box:shape-notice",
  "@matomezu/box:shape-heading",
  "@matomezu/shape:shape-rounded",
  "@matomezu/shape:shape-diamond",
  "@matomezu/shape:shape-parallelogram",
  "@matomezu/shape:shape-parallelogram-reversed",
  "@matomezu/shape:shape-trapezoid",
  "@matomezu/shape:shape-trapezoid-reversed",
  "@matomezu/shape:shape-hexagon",
  "@matomezu/shape:shape-circle",
  "@matomezu/class-er:shape-class",
  "@matomezu/class-er:shape-table",
  { capability: "@matomezu/base:art" }, // シェイプ（art の絵と、追加プラグインが base の部品で作った物。機能台帳の順）
  "@matomezu/rating:shape-rating",
  "@matomezu/scrap:shape-scrap-box",
  "@matomezu/line:connector-line",
] as const

// 背景で中身ごと拡大して描く形（テキストレンジとシェイプとリスト）。置いたときは等倍で、角のつまみで中身ごと拡大する
const SCALED_ITEMS = [
  "@matomezu/shape:shape-rounded",
  "@matomezu/shape:shape-diamond",
  "@matomezu/shape:shape-parallelogram",
  "@matomezu/shape:shape-parallelogram-reversed",
  "@matomezu/shape:shape-trapezoid",
  "@matomezu/shape:shape-trapezoid-reversed",
  "@matomezu/shape:shape-hexagon",
  "@matomezu/shape:shape-circle",
  "@matomezu/shape:shape-number-circle",
  "@matomezu/list:shape-list", // リストは、高さを中身に合わせ、幅だけを変える
  { capability: "@matomezu/base:art" }, // シェイプ（art の絵と、追加プラグインが base の部品で作った物。機能台帳の順）
] as const
// 背景に置く形（ページの slide。背景編集モードで置く。ケイパビリティ on-slide を持つ形: 描画シェイプ・スクラップボックス・テキストレンジ・シェイプ・リスト）
const BACKGROUND_ITEMS = [
  "@matomezu/slide:slide-text",
  "@matomezu/slide:slide-callout",
  "@matomezu/slide:slide-free-line",
  "@matomezu/slide:slide-line",
  "@matomezu/slide:slide-ellipse",
  "@matomezu/slide:slide-rectangle",
  "@matomezu/slide:slide-block-arrow",
  "@matomezu/slide:slide-pattern",
  "@matomezu/scrap:shape-scrap-box",
  "@matomezu/shape:shape-star", // 星形は、星の大きさと字の大きさを別に変えるので、中身ごとは拡大しない
  ...SCALED_ITEMS,
] as const

export const DRAWING = kit.definePageType({
  id: "drawing",
  version: 1,
  title: "Drawing",
  examples: [
    SYSTEM_EXAMPLE,
    USECASE_EXAMPLE,
    COMPARE_OPTIONS_EXAMPLE,
    TALK_WITH_NUMBERS_EXAMPLE,
    CLASS_EXAMPLE,
    ER_EXAMPLE,
  ],
  duplicatesPages: true, // 中の id を指す項目は、線の両端と接点パート（写しが付け替える。つなぐものの idProps）と、survivesRenewedIds: false の形（その形のあるページは複製を断る）だけ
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
    scaled: { items: SCALED_ITEMS, scale: 1 },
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
  typeSettingLines: [{ label: kit.message("Lines row"), settings: ["@matomezu/line:line-route"] }],
})
