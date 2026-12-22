// スライドのページのタイプ: ページ 1 枚がスライド 1 枚で、中身はページの slide（ケイパビリティ on-slide を持つ形の並び。scales を持つ形は中身ごと拡大して描く）だけで出来ている。ページの items に置く箱や線などのアイテムは置かない。
// 描画シェイプは押し合わず、紙をはみ出てもよい（紙は表示の範囲で、スライドとして見せるときははみ出た所が切れる）。
// プレゼンテーションは専用（slide）で、紙のプレゼンテーション（paper）の置く・動かす・大きさを変えるアクションは付かない。道具は自分の組（tools.ts。選択・ハンド・鳥）
import { slideOf } from "../../../plugin-api"
import {
  BINDER_BACKGROUND_LAID,
  DIAGRAM_THEME_TYPE,
  itemMinimapMarks,
  itemsSearch,
  PAGE_PAPER_COLOR,
  PAGE_THEME,
  PAPER_IDS,
  slideAiBrokenWords,
  slideAiPlaced,
  slideAiTruncated,
} from "../../base"
import { BEFORE_AFTER_EXAMPLE, COVER_EXAMPLE, STEPS_EXAMPLE, THREE_POINTS_EXAMPLE } from "./examples"
import { kit } from "./kit"
import { slidePrintSheets } from "./print"
import { SLIDE_PRINT } from "./print-setting"
import { PLACED_SCALE } from "./scale"
import { SLIDE_TOOLS } from "./tools"

export const SLIDE_PRESENTATION = kit.definePresentation({
  id: "slide",
  wheel: "turn-pages", // ステージのホイールでスライドをめくる
  minimap: itemMinimapMarks, // ミニマップには、描画シェイプの絵を描く
  aiPlaced: slideAiPlaced, // AI には、slide の形の描いた位置と大きさ（拡大率をかけた外の大きさ）を見せる
  aiTruncated: slideAiTruncated, // slide の形の、文字が全部は出ない所も
  aiBrokenWords: slideAiBrokenWords, // slide の形の、語の途中で折り返した所も
  printSheets: slidePrintSheets, // 印刷区画は、紙 1 枚（描画シェイプが紙に掛かれば載っている）
  // 描画シェイプの文字を探す（base の検索。項目は slide-update で替える）
  search: itemsSearch(slideOf, (item, props) => ({ action: "@matomezu/slide:slide-update", args: { item, props } })),
})

// スライドに置く形は、ケイパビリティ on-slide を持つ形を機能台帳の順に。そのうち scales を持つ形は中身ごと拡大し、
// 置いたときの拡大率（PLACED_SCALE）をかけて描く
const SLIDE_ITEMS = [{ capability: "@matomezu/slide:on-slide" }] as const
const SCALED_ITEMS = [{ capability: "@matomezu/slide:scales" }] as const

export const SLIDE_PAGE = kit.definePageType({
  id: "slide",
  version: 1,
  title: "Slide",
  grouping: "binder", // スライドはいつもスライドのバインダに入る
  examples: [COVER_EXAMPLE, THREE_POINTS_EXAMPLE, STEPS_EXAMPLE, BEFORE_AFTER_EXAMPLE],
  duplicatesPages: true, // 描画シェイプは id を指す項目を持たないので、ページを複製できる
  // 1 つのスライド（バインダ）の中は、紙と向きをそろえる
  paper: { allowed: PAPER_IDS, default: "@matomezu/base:ratio-16x9", orientation: "landscape" },
  items: { allowed: [] },
  slide: {
    allowed: SLIDE_ITEMS,
    scaled: { items: SCALED_ITEMS, scale: PLACED_SCALE },
  },
  // バインダごとに、すべてのスライドの下に敷くバインダ背景を 1 枚持つ（スライドごとに、敷くかを設定の項目で選ぶ）
  binderBackground: true,
  actions: {},
  theme: "@matomezu/base:standard",
  themeTypes: [DIAGRAM_THEME_TYPE],
  presentation: SLIDE_PRESENTATION.id,
  tokens: [],
  tools: SLIDE_TOOLS.id,
  settings: [PAGE_THEME.id, PAGE_PAPER_COLOR.id, SLIDE_PRINT.id, BINDER_BACKGROUND_LAID.id],
})
