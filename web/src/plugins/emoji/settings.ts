// 利用者の設定の項目 2 つ: 最近使った絵文字（字の並び。項目のビューを持たず、値の形から入力Formを作れないので設定画面に出ない）と、絵文字の肌色（設定画面の「全体」にも出る）。
// どちらも利用者だけが変える。最近使った物の数は読むときと書くときに切る（数を変えても、保存した値を読めるように）
import { z } from "zod"
import { kit } from "./kit"

export const RECENT = kit.defineSetting({
  id: "recent",
  title: "Recent emoji",
  schema: z.array(z.string()),
  default: [],
  userOnly: true,
})

// 肌色の値（並びは table.ts の肌色の番号 0〜5 の順）
export const SKIN_TONE_VALUES = ["none", "light", "medium-light", "medium", "medium-dark", "dark"] as const

// 肌色の値ごとの名前（設定画面の選択肢と、パネルの肌色のボタン）
export const SKIN_TONE_TITLES = {
  none: kit.message("No skin tone"),
  light: kit.message("Light skin tone"),
  "medium-light": kit.message("Medium-light skin tone"),
  medium: kit.message("Medium skin tone"),
  "medium-dark": kit.message("Medium-dark skin tone"),
  dark: kit.message("Dark skin tone"),
} as const satisfies Record<(typeof SKIN_TONE_VALUES)[number], string>

export const SKIN_TONE = kit.defineSetting({
  id: "skin-tone",
  title: "Emoji skin tone",
  schema: z.enum(SKIN_TONE_VALUES),
  default: "none",
  userOnly: true,
  proposable: true,
  optionTitles: SKIN_TONE_TITLES,
})
