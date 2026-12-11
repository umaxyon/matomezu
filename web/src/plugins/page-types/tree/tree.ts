// ツリーのページのタイプ: ページごとに紙を置き、ページのフィールド root（根）から伸びる木を、自分のプレゼンテーション（tree）で紙に描く。紙に置けるアイテムは無い。
// 伸びる向き・節の大きさの選び方・節の形・線の形は、ページの設定の項目（grow.ts・size.ts・shape.ts・line-shape.ts）。新しいページを作るダイアログは自分の物を名指し、根の項目は設定のダイアログのページのタブに足す（TreeRootSettings.tsx）。道具は自分の組（tools.ts。編集とハンド）。
// 見た目（テーマと紙の色）は base の設定の項目で変えられる。根の本文は太字と文字の色で装飾できる

import type { NewPageDialogArgs } from "../../../plugin-api"
import { SHOWN_KINDS } from "../../../plugin-api"
import {
  BACKGROUND_PRINT,
  DIAGRAM_THEME_TYPE,
  newPageShownOf,
  PAGE_PAPER_COLOR,
  PAGE_THEME,
  PAPER_IDS,
} from "../../base"
import { treeAiColors, treeAiTruncated } from "./ai"
import { nodeOf } from "./edit"
import { GOAL_EXAMPLE, ORGANIZATION_EXAMPLE } from "./examples"
import { treeFits } from "./fit"
import { GROW, growSidesOf } from "./grow"
import { kit } from "./kit"
import { laidOrigin, laidPage } from "./layout"
import { treeMinimap } from "./minimap"
import { TreeRootSchema, treeRootOf } from "./node"
import { pageFieldsInput } from "./page-fields"
import { treePrintSheets } from "./print"
import { TREE_SEARCH } from "./search"
import { TREE_TOOLS } from "./tools"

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
  "@matomezu/slide:slide-callout",
  "@matomezu/slide:slide-free-line",
  "@matomezu/slide:slide-line",
  "@matomezu/slide:slide-ellipse",
  "@matomezu/slide:slide-rectangle",
  "@matomezu/slide:slide-block-arrow",
  "@matomezu/slide:slide-pattern",
  "@matomezu/scrap:shape-scrap-box",
  ...SCALED_ITEMS,
] as const

// ツリーのキーの範囲（ツリーのプレゼンテーションで描いている間に探す）
export const TREE_KEY_SCOPE = kit.defineKeyScope({ id: "tree", title: "Tree", commandsFrom: "stage" })

// ツリーのプレゼンテーション: 紙の上に、根から伸びる木を描く。カレントのステージがこれで描いている間は、ツリーのキーの範囲を探す
export const TREE_PRESENTATION = kit.definePresentation({
  id: "tree",
  keyScope: TREE_KEY_SCOPE.id,
  minimap: treeMinimap, // ミニマップには、節を四角で、線を両端を結ぶ線で描く
  printSheets: treePrintSheets, // 印刷区画は、木を並べて節が入るだけ
  search: TREE_SEARCH, // 節の文字を探して替える（search.ts）
  aiTruncated: treeAiTruncated, // AI には、キャプションが … で切れた節と、節と線の描いた色を見せる（ai.ts）
  aiColors: treeAiColors,
})

// ツリーのページを作るダイアログ（ページ名・伸びる向き・根のキャプション）
export const NEW_TREE_PAGE_DIALOG = kit.defineDialogWith<NewPageDialogArgs>()({
  id: "page-new",
  title: "New tree",
  content: newPageShownOf,
})

// ツリーのビューが開く右クリックのメニュー: 紙の画面（このプラグインの ui で core/catalog.ts に書き足す）
export const TREE_CONTEXT = kit.name("tree-context")

// 節の右クリックのメニュー（右クリックした節を選んでから開く。このプラグインの ui で core/catalog.ts に書き足す）
export const NODE_CONTEXT = kit.name("node-context")

// 子の節の大きさの選び方を変えるダイアログ（開いたステージのブックの、ページ page の節 node）
export const NODE_SIZE_DIALOG = kit.defineDialogWith<{ page: string; node: string }>()({
  id: "node-size-edit",
  title: "Node size",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.node, page: a.page }),
  edits: a => [a.node],
})

// 節の塗りのテーマキー（無ければテーマの塗り。節の色を選ぶときの「なし」の色）
export const NODE_FILL = { id: kit.name("tree-node-fill"), fallback: "fill" } as const

export const TREE = kit.definePageType({
  id: "tree",
  version: 1,
  title: "Tree",
  examples: [GOAL_EXAMPLE, ORGANIZATION_EXAMPLE],
  duplicatesPages: true, // ページの中の物は id を指す項目を持たないので、ページを複製できる
  grouping: "none",
  pageFieldsInput, // 根は作るときに子ごと受けて id を振り、直すときは根のキャプション・本文・本文を描くか・色だけ
  // 木が紙に入らないページは問題（base のページ・ブックのアクションは書かない）
  pageProblem: (catalog, page, setting, grow) =>
    treeFits(catalog, page, setting, grow) ? null : { message: kit.message("Does not fit on the paper") },
  // 可変ページは、根のある側を固定して残りの向きへ増やす（中央なら 4 つとも。base の拡張ポイント）
  grow: { sides: setting => growSidesOf(setting(GROW)) },
  // 左（上）へ増やすとき、木全体を右・下へずらした印刷区画の数（ページの slide の形も、同じだけずらして描く。base の拡張ポイント）
  contentOrigin: (catalog, page, setting, grow) => laidOrigin(laidPage(catalog, page, { setting, grow })),
  // 節の名前はキャプション（base の labelOf）
  labelOf: (page, id) => {
    const root = treeRootOf(page)
    return (root?.id === id ? root.caption : root && nodeOf(root, id)?.caption) ?? ""
  },
  paper: {
    allowed: PAPER_IDS,
    default: "@matomezu/base:a4",
    orientation: "landscape",
  },
  fields: { root: TreeRootSchema },
  dialogs: { add: NEW_TREE_PAGE_DIALOG.id },
  items: { allowed: [] },
  slide: {
    allowed: BACKGROUND_ITEMS,
    background: true,
    scaled: { items: SCALED_ITEMS, scale: 1 },
  },
  actions: {}, // 使うアクションは、プレゼンテーション・ページについて来る
  theme: "@matomezu/base:standard",
  themeTypes: [DIAGRAM_THEME_TYPE], // 使えるテーマのテーマタイプ
  presentation: TREE_PRESENTATION.id,
  tokens: [
    NODE_FILL,
    { id: "tree-node-line", value: "#cdcdd6", themeValues: { "@matomezu/base:matomezu": "#e3dbd2" } }, // 節の枠線（標準は淡い灰色。テーマごとの値は themeValues）
    { id: "tree-node-text", fallback: "text" },
    { id: "tree-node-radius", value: "6px", shades: "one" }, // 節の角の丸み
    { id: "tree-line", fallback: "line" }, // 親から子への線
  ],
  tools: TREE_TOOLS.id,
  settings: [
    PAGE_THEME.id,
    PAGE_PAPER_COLOR.id,
    kit.name("grow"),
    kit.name("node-size"),
    kit.name("node-shape"),
    kit.name("line-shape"),
    BACKGROUND_PRINT.id,
  ],
  typeSettingLines: [
    {
      label: kit.message("Node row"),
      settings: [kit.name("node-shape"), { id: kit.name("node-size"), label: kit.message("Size part") }],
    },
    { label: kit.message("Lines row"), settings: [kit.name("line-shape")] },
  ],
})
