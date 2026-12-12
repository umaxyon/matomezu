// 伝言期限: 読まれたあと、利用者トリガートークから伝言が消えるまでの時間（利用者の設定の項目）と、消える時点の計算（読んだら消す伝言は、読まれた時点で消える）
import { z } from "zod"
import { kit } from "../kit"

// 選べる伝言期限: 分の数（0 は利用者トリガートークがあったらすぐ）と、消さない（never）
const NOTE_EXPIRY_CHOICES = ["0", "5", "15", "30", "60", "480", "never"] as const
export const NOTE_EXPIRY = kit.defineSetting({
  id: "note-expiry",
  title: "Note expiry",
  help: kit.message("A note the AI has read goes away when you talk to that AI after this time"),
  schema: z.enum(NOTE_EXPIRY_CHOICES),
  default: "60",
  optionTitles: {
    "0": kit.message("Right away"),
    "5": kit.message("5 minutes"),
    "15": kit.message("15 minutes"),
    "30": kit.message("30 minutes"),
    "60": kit.message("60 minutes"),
    "480": kit.message("8 hours"),
    never: kit.message("Never"),
  },
})

// 会話の時点 talkedAt から、伝言期限 choice（設定の値。形に合わなければ既定）が過ぎる時点（消さないなら null）
function expiryFrom(talkedAt: string, choice: unknown): string | null {
  const parsed = NOTE_EXPIRY.schema.safeParse(choice)
  const value = parsed.success ? parsed.data : NOTE_EXPIRY.default
  if (value === "never") return null
  const ms = Date.parse(talkedAt) + Number(value) * 60_000
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}

type ExpiryProps = { readAt?: string; talkedAt?: string; removeOnRead: boolean }

// 伝言 props が消える時点（まだ決まらないか、消さないなら null）: 読んだら消す伝言は読まれた時点、ほかは利用者トリガートークから伝言期限 choice が過ぎた時点
export function noteExpiresAt(props: ExpiryProps, choice: unknown): string | null {
  if (props.removeOnRead) return props.readAt ?? null
  return props.talkedAt ? expiryFrom(props.talkedAt, choice) : null
}

// 分の数を、時間と分に分ける（画面に「2 時間 10 分」と出すため）
export const hoursAndMinutes = (minutes: number): { h: number; m: number } => ({
  h: Math.floor(minutes / 60),
  m: minutes % 60,
})

// 読まれた伝言 props が消えるまでの、スタンドに出す見込み: まだ利用者トリガートークが無い（利用者トリガートークから minutes 分で消える）・数え始めた（時点 now から
// あと minutes 分。1 分未満は切り上げ、過ぎていれば 0）。読まれていない・消さない設定なら null
export type ExpiryOutlook = { kind: "after-talk"; minutes: number } | { kind: "left"; minutes: number }

export function expiryOutlook(props: ExpiryProps, choice: unknown, now: Date): ExpiryOutlook | null {
  if (props.readAt === undefined) return null
  const parsed = NOTE_EXPIRY.schema.safeParse(choice)
  const value = parsed.success ? parsed.data : NOTE_EXPIRY.default
  if (!props.removeOnRead && value !== "never" && props.talkedAt === undefined)
    return { kind: "after-talk", minutes: Number(value) }
  const at = noteExpiresAt(props, value)
  if (at === null) return null
  return { kind: "left", minutes: Math.max(0, Math.ceil((Date.parse(at) - now.getTime()) / 60_000)) }
}
