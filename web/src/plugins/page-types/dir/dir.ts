// ディレクトリ構成図のページのタイプ: ページごとに紙を置き、ページのフィールド root（根のフォルダ）から下の中身を、自分のプレゼンテーション（dir）で上から下へ並べて描く。紙に置けるアイテムは無い。
// 新しいページを作るダイアログは自分の物（根のフォルダの名前を聞く）、設定のダイアログは base の物（ページ名・削除と、説明の見せ方の設定の項目）。道具は自分の組（tools.ts。鉛筆とハンド）。
// 見た目（テーマと紙の色）は base の設定の項目で変えられる。名前は太字と文字の色で装飾できる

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
import { dirAiColors, dirAiTruncated } from "./ai"
import { nodeOf } from "./edit"
import { PROJECT_EXAMPLE } from "./examples"
import { dirFits } from "./fit"
import { kit } from "./kit"
import { dirMinimap } from "./minimap"
import { DirFolderSchema, dirRootOf } from "./node"
import { pageFieldsInput } from "./page-fields"
import { dirPrintSheets } from "./print"
import { DIR_SEARCH } from "./search"
import { DIR_TOOLS } from "./tools"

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

// ディレクトリ構成図のキーの範囲（このプレゼンテーションで描いている間に探す）
export const DIR_KEY_SCOPE = kit.defineKeyScope({ id: "dir", title: "Directory", commandsFrom: "stage" })

// ディレクトリ構成図のプレゼンテーション: 紙の上に、根のフォルダから下の中身を並べて描く。カレントのステージがこれで描いている間は、自分のキーの範囲を探す
export const DIR_PRESENTATION = kit.definePresentation({
  id: "dir",
  keyScope: DIR_KEY_SCOPE.id,
  minimap: dirMinimap, // ミニマップには、行を四角で、罫線を線で描く
  printSheets: dirPrintSheets, // 印刷区画は、行と説明が入るだけ
  search: DIR_SEARCH, // 節の文字を探して替える（search.ts）
  aiTruncated: dirAiTruncated, // AI には、説明が全部は出ない行と、行と罫線の描いた色を見せる（ai.ts）
  aiColors: dirAiColors,
})

// ディレクトリ構成図のページを作るダイアログ（ページ名・根のフォルダの名前）
export const NEW_DIR_PAGE_DIALOG = kit.defineDialogWith<NewPageDialogArgs>()({
  id: "page-new",
  title: "New directory diagram",
  content: newPageShownOf,
})

// ビューが開く右クリックのメニュー: 紙の画面と、行（右クリックした行を選んでから開く）（このプラグインの ui で core/catalog.ts に書き足す）
export const DIR_CONTEXT = kit.name("dir-context")
export const NODE_CONTEXT = kit.name("node-context")

// ノード（中身。根も）の設定のダイアログ（開いたステージのブックの、ページ page の中身 node の名前・説明・色）
export const NODE_SETTINGS_DIALOG = kit.defineDialogWith<{ page: string; node: string }>()({
  id: "node-settings",
  title: "Node settings",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.node, page: a.page }),
  edits: a => [a.node],
})

export const DIR = kit.definePageType({
  id: "dir",
  version: 1,
  title: "Directory",
  examples: [PROJECT_EXAMPLE],
  duplicatesPages: true, // ページの中の物は id を指す項目を持たないので、ページを複製できる
  grouping: "none",
  pageFieldsInput, // 根は作るときに中身ごと受けて id を振る。直すときは受けない（中身はディレクトリ構成図のアクションで替える）
  // 行が紙に入らないページは問題
  pageProblem: (catalog, page, _setting, grow) =>
    dirFits(catalog, page, grow) ? null : { message: kit.message("Does not fit on the paper") },
  grow: { sides: () => ({ up: false, down: true, left: false, right: true }) }, // 可変ページは、根のある左上を固定して右と下へ増やす（base の拡張ポイント）
  // 行の名前は、ファイルやフォルダの名前（base の labelOf）
  labelOf: (page, id) => {
    const root = dirRootOf(page)
    return (root && nodeOf(root, id)?.name) ?? ""
  },
  paper: {
    allowed: PAPER_IDS,
    default: "@matomezu/base:a4",
    orientation: "portrait",
  },
  fields: { root: DirFolderSchema },
  dialogs: { add: NEW_DIR_PAGE_DIALOG.id },
  items: { allowed: [] },
  slide: {
    allowed: BACKGROUND_ITEMS,
    background: true,
    scaled: { items: SCALED_ITEMS, scale: 1 },
  },
  actions: {}, // 使うアクションは、プレゼンテーションについて来る
  theme: "@matomezu/base:standard",
  themeTypes: [DIAGRAM_THEME_TYPE], // 使えるテーマのテーマタイプ
  presentation: DIR_PRESENTATION.id,
  tokens: [
    { id: "dir-text", fallback: "text" }, // 名前の字
    { id: "dir-line", fallback: "line" }, // 罫線
  ],
  tools: DIR_TOOLS.id,
  settings: [PAGE_THEME.id, PAGE_PAPER_COLOR.id, kit.name("notes"), BACKGROUND_PRINT.id], // notes は説明の見せ方（notes.ts）
  typeSettingLines: [{ label: kit.message("Descriptions row"), settings: [kit.name("notes")] }],
})
