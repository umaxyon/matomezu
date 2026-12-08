// 待ち催促の郵便: 作業中の AI が利用者を待ったまま決まった長さ動かないとき、常駐が利用者に送る 1 通（送り手は matomezu）。
// 中身は、待っているワークルームと作業と、AI待機対象の並び（下の UserWait）。AI待機対象に全部答えたら、常駐が answeredAt を書く（既読にはしない。画面が「回答済み」と出す）。
// 利用者の答えを待つ郵便ではない（awaitsUser を名乗ると、待ち催促そのものが利用者を待つ物に数えられる）
import { z } from "zod"
import { kit } from "../kit"
import { INBOX_AI } from "../mail/inbox-section"
import { WORK_KEY } from "../participant/workroom"

// 利用者への AI待機対象 1 つ: 答えを待つ郵便（mail はその id）・郵便が消えても答えを待つ物（book の中のバインダ binder）・
// その参加者への承認待ちの AI 間メッセージ（message はその id、senderRoom は送り手のワークルームの名前）・ツールの使用の許可。
// key は AI待機対象を見分ける鍵（待ち催促を AI待機対象 1 つに 1 度だけ送る覚えに使う）
const UserWaitSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("mail"), key: z.string().min(1), mail: z.string().min(1) }),
  z.strictObject({
    kind: z.literal("binder"),
    key: z.string().min(1),
    book: z.string().min(1),
    binder: z.string().min(1),
  }),
  z.strictObject({
    kind: z.literal("message"),
    key: z.string().min(1),
    message: z.string().min(1),
    senderRoom: z.string(),
  }),
  z.strictObject({ kind: z.literal("permission"), key: z.string().min(1) }),
])

export type UserWait = z.output<typeof UserWaitSchema>

// 待ち催促の郵便の中身: 待っているワークルーム workroom とその名前 room（送ったときの）、作業 work とその名前 workTitle（送ったときの）、
// 動いていなかった分 minutes、AI待機対象の並び waits、AI待機対象に全部答えた時点 answeredAt（まだなら無い）
export const WaitNudgeMailSchema = z.strictObject({
  workroom: z.string().min(1),
  room: z.string().min(1),
  work: WORK_KEY,
  workTitle: z.string(),
  minutes: z.number().int().min(1),
  waits: z.array(UserWaitSchema).min(1),
  answeredAt: z.string().optional(),
})
export type WaitNudgeMailProps = z.output<typeof WaitNudgeMailSchema>

// 郵便 props の待ち催促の中身（形が合わなければ undefined）
export const waitNudgeMailOf = (props: unknown): WaitNudgeMailProps | undefined =>
  WaitNudgeMailSchema.safeParse(props).data

export const WAIT_NUDGE_MAIL = kit.defineMail({
  id: "wait-nudge",
  title: "Wait nudge",
  aiDescription:
    "A wait nudge: matomezu sends it to the user by itself when an AI has waited for the user's answer for long without moving. AIs do not send it.",
  props: WaitNudgeMailSchema,
  aiBrief: (p: WaitNudgeMailProps) => `${p.room}: ${p.workTitle}`,
  inboxSection: INBOX_AI.id,
  shown: {
    title: (p: WaitNudgeMailProps, t) =>
      t(kit.message("{room} has waited {minutes} minutes"), { room: p.room, minutes: p.minutes }),
    body: (p: WaitNudgeMailProps, t) =>
      t(kit.message("{room} has not moved for {minutes} minutes in {work}, waiting for your answer. It waits for:"), {
        room: p.room,
        minutes: p.minutes,
        work: p.workTitle,
      }),
  },
})
