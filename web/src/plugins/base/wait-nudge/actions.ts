// 待ち催促のアクション: 常駐が、AI が利用者を長く待つときに利用者として行う 2 つ（runsWhenAIWaitsLong。引数は base の判定 workroomWaitNudgeFrom が返す）。
// wait-nudge は待ち催促の郵便を足し、催促した AI待機対象の鍵をワークルームのレコードの nudgedWaits に覚える（同じ書き込み。今の AI待機対象に絞る）。
// まだ催促していない AI待機対象が無ければ断る（常駐が 30 秒ごとに確かめて重ねても、AI待機対象 1 つに 1 度）。
// wait-nudge-answered は、AI待機対象に全部答えた待ち催促の郵便に、答えた時点 answeredAt を書く（既読にはしない）
import { z } from "zod"
import { idInText } from "../../../core/id-in-text"
import { NO_RECORD } from "../../../core/records"
import { kit } from "../kit"
import { MAIL, matomezuMailAdded, READS_MAILBOX_KEYS } from "../mail/subject"
import { WORKROOM, workroomInRecords } from "../participant/workroom"
import { WAIT_NUDGE_MAIL, WaitNudgeMailSchema, waitNudgeMailOf } from "./mail"

// 待ち催促の郵便の送り手の名前
const MATOMEZU = "matomezu"

export const WAIT_NUDGE = kit.defineAction({
  id: "wait-nudge",
  aiDescription:
    "Done by matomezu by itself (as the user) when an AI has waited for the user's answer for long without moving: adds a wait nudge mail to the user's mailbox. AIs cannot do it.",
  title: "Send a wait nudge",
  target: MAIL.id,
  userOnly: true,
  runsWhenAIWaitsLong: "nudge",
  writes: [WORKROOM.id],
  reads: args => [...READS_MAILBOX_KEYS(), { subject: WORKROOM.id, id: args.workroom }],
  args: WaitNudgeMailSchema.omit({ answeredAt: true }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this sends a new mail: leave on out" }
    const room = workroomInRecords(ctx.records, args.workroom)
    if (room === NO_RECORD) return { declined: `no workroom ${idInText(args.workroom)}` }
    const nudged = new Set(room.nudgedWaits ?? [])
    if (args.waits.every(w => nudged.has(w.key))) return { declined: "every wait was nudged already" }
    const added = matomezuMailAdded(ctx, { mail: WAIT_NUDGE_MAIL.id, from: MATOMEZU, sentAt: ctx.now, props: args })
    if ("declined" in added) return added
    return {
      next: added.next,
      result: { mail: added.next.id },
      others: [{ subject: WORKROOM.id, id: room.id, record: { ...room, nudgedWaits: args.waits.map(w => w.key) } }],
    }
  },
})

export const WAIT_NUDGE_ANSWERED = kit.defineAction({
  id: "wait-nudge-answered",
  aiDescription:
    "Done by matomezu by itself (as the user) when the user has answered every wait of the wait nudge mail named by on.record: marks it answered (it stays unread if the user has not opened it). AIs cannot do it.",
  title: "Mark a wait nudge answered",
  target: MAIL.id,
  userOnly: true,
  runsWhenAIWaitsLong: "settle",
  args: z.strictObject({}),
  run: (now, _, ctx) => {
    if (now === NO_RECORD) return { declined: "name the mail with on.record" }
    const p = now.mail === WAIT_NUDGE_MAIL.id ? waitNudgeMailOf(now.props) : undefined
    if (!p) return { declined: `the mail ${idInText(now.id)} is not a wait nudge` }
    if (p.answeredAt) return { declined: `the wait nudge ${idInText(now.id)} was answered already` }
    return { next: { ...now, props: { ...p, answeredAt: ctx.now } }, result: {} }
  },
})
