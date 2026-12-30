// 文言の表の型と、土台の文言。鍵に言語ごとの文を対応させる。{name} は t() に渡す値で置き換える。
// プラグインは自分の文言を defineMessages で書いて pluginKit に渡し、core/catalog.ts（MessageTable）に書き足す。pluginKit が id を付けた文言の組（MessageSetDef）にする。
// 言語は言語パック（LanguagePackDef。kit.defineLanguagePack）が持ち込む。パックは言語の名前と、どのプラグインの文言にでも足せる訳を持つ。
// 土台の文言と言語の id の頭は matomezu（id が matomezu のプラグインを入れると、同じ id の重なり E001 で止まる）
import type { LanguagePackExtras, MessageKey, MessageSetExtras } from "../catalog"

export type Lang = string // 言語の id（BCP 47 の言語タグ。言語と、要るときだけ地域: "en"・"ja"・"zh-CN" など）

// 1 つの文言の言語ごとの訳。指定した言語の訳が無ければ en の文、それも無ければ鍵を使う
export type Translations = Readonly<Record<Lang, string>>
// 文言の鍵 → 訳
export type MessageMap = Readonly<Record<string, Translations>>

// 文言の組: プラグイン 1 つの文言（id は「プラグインの id:messages」。pluginKit が付ける）
export interface MessageSetDef extends MessageSetExtras {
  id: string
  messages: MessageMap
}

// 書いた鍵と訳を文字のまま型に残す（core/catalog.ts の MessageTable で、同じ鍵に違う訳を書き足すと型の誤りになる）
export const defineMessages = <const M extends Record<string, Translations>>(messages: M): M => messages

// 言語パック: 言語 1 つの名前（その言語自身の書き方）と、文言の鍵 → 訳。
// プラグインが自分の文言に持つ訳より、パックの訳が勝つ。インスタンスに無い鍵の訳は使わない
export interface LanguagePackDef extends LanguagePackExtras {
  id: string // 「プラグインの id:言語を小文字にした物」（kit.defineLanguagePack が付ける。1 つのプラグインは同じ言語を 2 組持たない）
  lang: Lang // BCP 47 の書き方（言語は小文字、地域は大文字: "zh-CN"）
  name: string
  messages: Readonly<Partial<Record<MessageKey, string>>>
  // この言語が今の言語のとき、matomezu 外観枠（スキンの字体で描く所）でスキンの字体より前に置く字体の名前（好む順）。ブックの中身には効かない
  screenFonts?: readonly string[]
  // この言語で受け持つ、ほかの言語タグ（ブラウザの言語などから選ぶとき: zh-CN のパックの "zh"・"zh-Hans"）。好む言語は長い方から短くして、lang とこれに合わせる
  alsoFor?: readonly Lang[]
}

// 言語タグの書き方（言語は小文字 2〜3 字、続く字の部分は、4 字の文字の種類は頭だけ大文字・地域は大文字か数字 3 字）
export const LANG_TAG = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$/

// 土台が持つ言語（英語は鍵そのもの。日本語の訳は、どの文言も自分の表に持つ）
export const LANGUAGES: readonly LanguagePackDef[] = [
  { id: "matomezu:en", lang: "en", name: "English", messages: {} },
  { id: "matomezu:ja", lang: "ja", name: "日本語", messages: {}, screenFonts: ["Noto Sans JP"] },
]

// 土台（core・store・ui）が使う文言
export const MESSAGES = defineMessages({
  "An edit could not be saved": { ja: "編集を反映できませんでした" },
  // 常駐が、時間のかかりすぎたアクションを打ち切った断りの原因（core/perform-refusals.ts の TIMED_OUT_TEXT）
  "Timed out": { ja: "タイムアウト" },
  // 内蔵ブラウザの窓で、利用者が押したあとに AI がブラウザを操作していたとき（store/perform.ts の pressRefused）
  "This was not sent. Click the screen once, then try again": {
    ja: "送りませんでした。画面を 1 回クリックしてから、もう一度行ってください",
  },
  // 内蔵ブラウザの窓で、AI が字を入れうるツールを動かしている間に変わった書きかけを、前に戻したとき（ui/unfinished-hooks.ts と、store/perform.ts の pressRefused）
  "Text that changed while the AI was using this browser was not kept. Check what you wrote": {
    ja: "AI がブラウザを操作している間に変わった文字は、保存していません。書いた文を確かめてください",
  },
  // 常駐が、定義と違う版で書いて残したレコードと同じ id へ書くアクションを断ったとき（internal/server/records.go の hiddenRecordMessage）
  "The data written by another version of the plugin is kept, so this cannot be written": {
    ja: "別のバージョンのプラグインで書いたデータがあるので、書けません",
  },
  // 土台のキーの範囲の題名（store/keys.ts）
  "Whole screen": { ja: "画面全体" },
  "Screens without stages": { ja: "ブックスクリーン以外の画面" },
  "While writing text": { ja: "文字を書いている間" },
  Stage: { ja: "ステージ" },
  "While a dialog is open": { ja: "ダイアログが開いている間" },
  "While a context menu is open": { ja: "右クリックのメニューが開いている間" },
  "While the right-press menu is open": { ja: "右プレスメニューが開いている間" },
})

// 土台の文言の組
export const CORE_MESSAGES: MessageSetDef = { id: "matomezu:messages", messages: MESSAGES }

declare module "../catalog" {
  interface MessageTable extends Readonly<typeof MESSAGES> {}
}

export type { MessageKey } from "../catalog"
