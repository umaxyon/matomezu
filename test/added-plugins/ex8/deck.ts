// ex8 のページのタイプ「単語帳」: ページ 1 つがカードの束で、カードの文字はページのフィールド cards に持つ（置けるアイテムは無い）。
// 自分のプレゼンテーション（カード）を持ち、ステージに紙を置かずにビューがカードを並べる。ページは紙を持ち、印刷プレビューでは 1 ページを紙 1 枚に描く

import { type ExampleDef, PAGE_THEME, PAPER_IDS, z } from "matomezu"
import { kit } from "./kit"

// 単語帳のテーマタイプ（自分で足す。単語帳はこれだけを使うので、選べるのは "all" のテーマと、黒板のテーマ）
export const CARD_THEMES = kit.name("cards")

// 黒板: 単語帳のテーマタイプのテーマ（図面などの、ほかのタイプのブックには出ない）
export const CHALK = kit.defineTheme({
  id: "chalk",
  title: "chalk",
  themeTypes: [CARD_THEMES],
  base: {
    surface: "#1f3b2d",
    paper: "#2b4c3a",
    "paper-line": "rgba(255, 255, 255, 0.15)",
    "paper-shadow": "rgba(0, 0, 0, 0.3)",
    text: "#f4f1e6",
    hint: "rgba(244, 241, 230, 0.6)",
    line: "#d8d3bf",
    fill: "#2b4c3a",
    accent: "#f2d16b",
  },
  palette: {
    primary: "#9cc8f2",
    secondary: "#d6b2f0",
    success: "#a8e0a0",
    warn: "#f2d16b",
    danger: "#f2a0a0",
    muted: "#c9c4b0",
  },
})

// カードのプレゼンテーションのステージごとのプラグイン状態: カードの並べ方（書いた順か、並べ替えるか）と、押して選んでいるカード（並びの位置）。
// 並べ方は画面の場所に入れるプラグイン状態（DECK_ORDER。読み直しても戻す）、選んでいるカードは入れないプラグイン状態（DECK_PICKED）
export const DECK_ORDERS = ["written", "sorted"] as const
export type DeckOrder = (typeof DECK_ORDERS)[number]

export const DECK_ORDER = kit.definePluginState({
  id: "order",
  scope: "stage",
  schema: z.enum(DECK_ORDERS),
  address: "replace",
  default: "written",
})

// 選んでいるカード（並びの位置。画面の場所には入れない。選んでいなければ無い）
export const DECK_PICKED = kit.definePluginStateOf<number>()({ id: "picked", scope: "stage" })

// カードのプレゼンテーション: ステージに紙を置かない（ビューが描く広さとスクロールを持つ）
export const CARDS = kit.definePresentation({ id: "cards", paper: false })

// 作例（サンプルのフォルダに並ぶ）: 果物の単語帳。カードの言葉は利用者の言語で引く
const FRUITS: ExampleDef = {
  id: kit.name("fruits"),
  title: kit.message("fruits"),
  whenToUse: kit.message("To learn words by theme"),
  aiDescription: "A deck of three fruit words.",
  content: t => ({
    paper: "@matomezu/base:a4",
    orientation: "portrait",
    cards: [t(kit.message("apple")), t(kit.message("orange")), t(kit.message("grape"))],
  }),
}

export const DECK = kit.definePageType({
  id: "deck",
  version: 1,
  title: "deck",
  examples: [FRUITS],
  duplicatesPages: true, // カードは言葉だけで id を指さないので、ページを複製できる
  grouping: "none",
  paper: { allowed: PAPER_IDS, default: "@matomezu/base:a4", orientation: "portrait" },
  fields: { cards: z.array(z.string()).describe("The cards' words, in order").optional() }, // 無ければカードは無い
  items: { allowed: [] },
  actions: {},
  theme: "@matomezu/base:standard",
  themeTypes: [CARD_THEMES],
  presentation: CARDS.id,
  tokens: [],
  settings: [PAGE_THEME.id],
})
