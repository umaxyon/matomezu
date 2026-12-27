// ソースのペインの見た目の利用者の設定の項目: 行番号を出すか（既定は出す）、カーソルのある行に下線を引くか、空白（半角・全角・Tab）を印で見せるか。
// どれも字を足さずに、テキストFormの下の写しに重ねて描く（view/SourceMirror.tsx）。空白の印を描くための、字と空白の分け方（blankRuns）も置く
import { z } from "zod"
import { kit } from "./kit"

export const LINE_NUMBERS = kit.defineSetting({
  id: "line-numbers",
  title: "Line numbers",
  schema: z.boolean(),
  default: true,
})

export const CURRENT_LINE = kit.defineSetting({
  id: "current-line",
  title: "Underline the cursor line",
  schema: z.boolean(),
  default: false,
})

export const SHOW_WHITESPACE = kit.defineSetting({
  id: "show-whitespace",
  title: "Show spaces and tabs",
  schema: z.boolean(),
  default: true,
})

export const SOURCE_LOOK_SETTINGS = [LINE_NUMBERS, CURRENT_LINE, SHOW_WHITESPACE] as const

// 空白の印の種類: 半角スペース・全角スペース・Tab
export type Blank = "space" | "wide" | "tab"
const BLANKS: Readonly<Record<string, Blank>> = { " ": "space", "\u3000": "wide", "\t": "tab" }

// 字の並び text を、空白でない字の続きと、空白 1 字ずつに分ける（空白の印を重ねて描くのに使う）
export function blankRuns(text: string): { text: string; blank: Blank | null }[] {
  const runs: { text: string; blank: Blank | null }[] = []
  for (const ch of text) {
    const blank = BLANKS[ch] ?? null
    const last = runs[runs.length - 1]
    if (blank === null && last && last.blank === null) last.text += ch
    else runs.push({ text: ch, blank })
  }
  return runs
}
