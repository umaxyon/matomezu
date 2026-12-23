// シーケンス図のページのタイプ: 登場する物（ライフライン）どうしのやり取り（シーケンスステップ）を、上から下へ時間の順に、自分のプレゼンテーション（sequence）で紙に描く。
// 位置は持たず、並びから決める（layout.ts）。紙に置けるアイテムは無い。番号を振るか・印刷の 2 枚目からも名前の箱を描くかは、ページの設定の項目（settings.ts）

import { z } from "zod"
import { SHOWN_KINDS } from "../../../plugin-api"
import { ART_TOKENS, DIAGRAM_THEME_TYPE, PAGE_PAPER_COLOR, PAGE_THEME, PAPER_IDS } from "../../base"
import { sequenceAiBrokenWords, sequenceAiColors, sequenceAiTruncated } from "./ai"
import {
  ASK_AI_EXAMPLE,
  EXPENSE_EXAMPLE,
  EXTERNAL_LOGIN_EXAMPLE,
  LOGIN_EXAMPLE,
  ORDER_EXAMPLE,
  UPLOAD_EXAMPLE,
} from "./examples"
import { overflowOf } from "./fit"
import { kit } from "./kit"
import { sequenceMinimap } from "./minimap"
import { pageFieldsInput } from "./page-fields"
import { sequencePrintSheets } from "./print"
import { SEQUENCE_SEARCH } from "./search"
import { LifelineSchema, lostLifeline, StepSchema, sequenceOf } from "./steps"
import { captionOf } from "./texts"
import { SEQUENCE_TOOLS } from "./tools"

// 背景に置く形（ページの slide。背景編集モードで置く）は、ケイパビリティ on-slide を持つ形を機能台帳の順に。
// そのうち scales を持つ形は中身ごと拡大して描く。置いたときは等倍で、角のつまみで中身ごと拡大する
const BACKGROUND_ITEMS = [{ capability: "@matomezu/slide:on-slide" }] as const
const SCALED_ITEMS = [{ capability: "@matomezu/slide:scales" }] as const

// シーケンス図のキーの範囲（シーケンス図のプレゼンテーションで描いている間に探す）
export const SEQUENCE_KEY_SCOPE = kit.defineKeyScope({
  id: "sequence",
  title: "Sequence diagram",
  commandsFrom: "stage",
})

export const SEQUENCE_PRESENTATION = kit.definePresentation({
  id: "sequence",
  keyScope: SEQUENCE_KEY_SCOPE.id,
  minimap: sequenceMinimap,
  printSheets: sequencePrintSheets,
  search: SEQUENCE_SEARCH,
  aiTruncated: sequenceAiTruncated,
  aiBrokenWords: sequenceAiBrokenWords,
  aiColors: sequenceAiColors,
})

// 右クリックのメニュー: 紙の画面・ライフライン・シーケンスステップ（右クリックした物を選んでから開く。このプラグインの ui で core/catalog.ts に書き足す）
export const SEQUENCE_CONTEXT = kit.name("sequence-context")
export const LIFELINE_CONTEXT = kit.name("lifeline-context")
export const STEP_CONTEXT = kit.name("step-context")

// ライフラインの名前を、箱で描くか、上に絵・下に名前の形で描くか
export const LIFELINE_PICTURE_DIALOG = kit.defineDialogWith<{ page: string; lifeline: string }>()({
  id: "lifeline-picture",
  title: "Box or picture",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.lifeline, page: a.page }),
  edits: a => [a.lifeline],
})

// シェイプの絵の塗りのテーマキー（箱の代わりの絵の色を選ぶときの「なし」の色）
export const PICTURE_FILL = { id: "@matomezu/base:art-fill", fallback: "fill" } as const

// 名前の箱の塗りのテーマキー（色を選ぶときの「なし」の色）
export const NAME_FILL = { id: kit.name("sequence-name-fill"), fallback: "fill" } as const

export const SEQUENCE = kit.definePageType({
  id: "sequence",
  version: 1,
  title: "Sequence diagram",
  examples: [LOGIN_EXAMPLE, ORDER_EXAMPLE, EXPENSE_EXAMPLE, UPLOAD_EXAMPLE, ASK_AI_EXAMPLE, EXTERNAL_LOGIN_EXAMPLE],
  duplicatesPages: true, // ページの中の id を指すのは矢印と補足の from・to だけなので、ページを複製できる
  grouping: "none",
  pageFieldsInput, // 作るときに全部を受けて id を振り、直すのはアクションだけ
  holds: page => {
    const data = sequenceOf(page)
    return data !== undefined && lostLifeline(data) === undefined
  },
  // 紙に入らないページは問題（base のページ・ブックのアクションは書かない）
  pageProblem: (catalog, page, setting, grow) => {
    const over = overflowOf(catalog, page, setting, grow)
    if (over === "none") return null
    return {
      message: kit.message(over === "width" ? "Does not fit the paper's width" : "Does not fit the paper's height"),
    }
  },
  // 可変ページは、時間の進む下と、ライフラインの増える右へ増やす
  grow: { sides: () => ({ up: false, down: true, left: false, right: true }) },
  labelOf: (page, id) => {
    const data = sequenceOf(page)
    return (data && captionOf(data, id)) ?? ""
  },
  paper: { allowed: PAPER_IDS, default: "@matomezu/base:a4", orientation: "portrait" },
  fields: { lifelines: z.array(LifelineSchema).min(1), steps: z.array(StepSchema) },
  items: { allowed: [] },
  slide: { allowed: BACKGROUND_ITEMS, background: true, scaled: { items: SCALED_ITEMS, scale: 1 } },
  actions: {}, // 使うアクションは、プレゼンテーション・ページについて来る
  theme: "@matomezu/base:standard",
  themeTypes: [DIAGRAM_THEME_TYPE],
  presentation: SEQUENCE_PRESENTATION.id,
  borrowedTokens: ART_TOKENS.map(t => t.id), // 名前の箱の代わりに描く、シェイプの絵の色
  tokens: [
    NAME_FILL,
    { id: "sequence-name-text", fallback: "text" },
    {
      id: "sequence-line",
      value: { light: "#a9a9b8", dark: "#6b6b7b" },
      themeValues: {
        "@matomezu/base:calm": { light: "#94b9c2", dark: "#447687" },
        "@matomezu/base:letterpress": { light: "#493e34", dark: "#d9c7aa" },
        "@matomezu/base:fruit": { light: "#c3aed4", dark: "#847593" },
      },
    }, // 名前の箱と囲みの枠線・縦の線
    { id: "sequence-arrow", fallback: "line" }, // 矢印の線と矢じり
    { id: "sequence-text", fallback: "text" }, // 矢印と囲みの字
    { id: "sequence-bar-fill", value: { light: "#dbe7fb", dark: "#33425e" } }, // 処理バーの塗り
    { id: "sequence-bar-line", value: { light: "#7d9fd8", dark: "#7f9ccf" } }, // 処理バーの枠線
    { id: "sequence-remark-fill", value: { light: "#fff6d6", dark: "#4a4327" } }, // 補足の塗り
    { id: "sequence-remark-text", value: { light: "#3d3a2e", dark: "#f1ead0" } }, // 補足の字
  ],
  tools: SEQUENCE_TOOLS.id,
  settings: [PAGE_THEME.id, PAGE_PAPER_COLOR.id, kit.name("numbers"), kit.name("repeat-names")],
  typeSettingLines: [{ label: kit.message("Arrows row"), settings: [kit.name("numbers")] }],
})
