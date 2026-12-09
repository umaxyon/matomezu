// スライドのページのタイプ: ページ 1 枚がスライド 1 枚で、中身はページの slide（ケイパビリティ on-slide を持つ形: 描画シェイプ・スクラップボックス・シェイプ・アートの並び。シェイプとアートは中身ごと拡大して描く）だけで出来ている。ページの items に置く箱や線などのアイテムは置かない。
// 描画シェイプは押し合わず、紙をはみ出てもよい（紙は表示の範囲で、スライドとして見せるときははみ出た所が切れる）。
// プレゼンテーションは専用（slide）で、紙のプレゼンテーション（paper）の置く・動かす・大きさを変えるアクションは付かない。道具は自分の組（tools.ts。選択・ハンド・鳥）
import { slideOf } from "../../../plugin-api"
import {
  DIAGRAM_THEME_TYPE,
  itemMinimapMarks,
  itemsSearch,
  PAGE_PAPER_COLOR,
  PAGE_THEME,
  PAPER_IDS,
  slideAiPlaced,
  slideAiTruncated,
} from "../../base"
import { STEPS_EXAMPLE, THREE_POINTS_EXAMPLE } from "./examples"
import { kit } from "./kit"
import { slidePrintSheets } from "./print"
import { SLIDE_PRINT } from "./print-setting"
import { SLIDE_TOOLS } from "./tools"

export const SLIDE_PRESENTATION = kit.definePresentation({
  id: "slide",
  minimap: itemMinimapMarks, // ミニマップには、描画シェイプの絵を描く
  aiPlaced: slideAiPlaced, // AI には、slide の形の描いた位置と大きさ（拡大率をかけた外の大きさ）を見せる
  aiTruncated: slideAiTruncated, // slide の形の、文字が全部は出ない所も
  printSheets: slidePrintSheets, // 印刷区画は、紙 1 枚（描画シェイプが紙に掛かれば載っている）
  // 描画シェイプの文字を探す（base の検索。項目は slide-update で替える）
  search: itemsSearch(slideOf, (item, props) => ({ action: "@matomezu/slide:slide-update", args: { item, props } })),
})

const SLIDE_ITEMS = [
  "@matomezu/slide:slide-text",
  "@matomezu/slide:slide-callout",
  "@matomezu/slide:slide-free-line",
  "@matomezu/slide:slide-line",
  "@matomezu/slide:slide-ellipse",
  "@matomezu/slide:slide-rectangle",
  "@matomezu/slide:slide-block-arrow",
  "@matomezu/scrap:shape-scrap-box",
  "@matomezu/shape:shape-star", // 星形は、星の大きさと字の大きさを別に変えるので、中身ごとは拡大しない
] as const

// 中身ごと拡大して描く形（シェイプとアート）。紙の箱や線の大きさで描くと文字や絵が小さく見えるので、置いたときの拡大率をかけて描く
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
const PLACED_SCALE = 2.4

export const SLIDE_PAGE = kit.definePageType({
  id: "slide",
  version: 1,
  title: "Slide",
  grouping: "binder", // スライドはいつもスライドのバインダに入る
  examples: [THREE_POINTS_EXAMPLE, STEPS_EXAMPLE],
  duplicatesPages: true, // 描画シェイプは id を指す項目を持たないので、ページを複製できる
  // 1 つのスライド（バインダ）の中は、紙と向きをそろえる
  paper: { allowed: PAPER_IDS, default: "@matomezu/base:ratio-16x9", orientation: "landscape" },
  items: { allowed: [] },
  slide: {
    allowed: [...SLIDE_ITEMS, ...SCALED_ITEMS],
    scaled: Object.fromEntries(SCALED_ITEMS.map(id => [id, PLACED_SCALE])),
  },
  actions: {},
  theme: "@matomezu/base:standard",
  themeTypes: [DIAGRAM_THEME_TYPE],
  presentation: SLIDE_PRESENTATION.id,
  tokens: [],
  tools: SLIDE_TOOLS.id,
  settings: [PAGE_THEME.id, PAGE_PAPER_COLOR.id, SLIDE_PRINT.id],
})
