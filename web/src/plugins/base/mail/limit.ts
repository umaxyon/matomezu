// 郵便箱の上限: 郵便が 1 通足されたら、同じ書き込みで、上限を超えた古い郵便を消す（どのプラグインのアクションが足しても、base のフォローステップが消す）。
// 消える郵便の種類が答えた AI 編集チケットの変え方（removed.ts）も返す
import type { FollowStepDef } from "../../../core/def/follow-step"
import { inOrder } from "../../../core/record-keys"
import { NO_RECORD, RECORDS_MAX } from "../../../core/records"
import { indexKeyRowsIn } from "../utils/index-key-rows"
import type { Mail } from "./mail"
import { ticketsOnRemoved } from "./removed"
import { MAIL, READS_MAILBOX_KEYS } from "./subject"

// 郵便箱に残す、いちばん多い数。超えたら、見た郵便のうち古い物から消す（見ていない郵便しか無ければ、古い物から）
const MAILBOX_LIMIT = 200

// 郵便箱の 1 通の、索引キーから分かる所（届いた順に並べた物）
interface MailKeys {
  id: string
  seen: boolean
}

// 郵便箱 mailbox（届いた順）を上限までにするために消す郵便の id（アクション 1 回で変えられる数を超えない）
function overLimit(mailbox: readonly MailKeys[]): readonly string[] {
  let over = Math.min(mailbox.length - MAILBOX_LIMIT, RECORDS_MAX - 1)
  if (over <= 0) return []
  const seen = mailbox.filter(m => m.seen)
  const drop = new Set(seen.slice(0, over).map(m => m.id))
  over -= drop.size
  for (const m of mailbox) {
    if (over <= 0) break
    if (!drop.has(m.id)) {
      drop.add(m.id)
      over--
    }
  }
  return mailbox.flatMap(m => (drop.has(m.id) ? [m.id] : []))
}

export const FOLLOW_MAILBOX_LIMIT: FollowStepDef<typeof MAIL.id> = {
  watches: MAIL.id,
  writes: [MAIL.id],
  // 足した郵便のときだけ、郵便箱の全部の索引キーを読む
  reads: c => (c.before === NO_RECORD ? READS_MAILBOX_KEYS() : []),
  follow: (c, ctx) => {
    if (c.before !== NO_RECORD) return {}
    const mailbox = inOrder(indexKeyRowsIn(ctx, MAIL.id), { key: "order", dir: "asc" }).map(m => ({
      id: m.id,
      seen: m.keys.seenAt !== undefined,
    }))
    const dropped = overLimit(mailbox)
    const gone = dropped.flatMap(id => {
      const mail = ctx.record(MAIL.id, id)
      return mail === undefined || mail === NO_RECORD ? [] : [mail as Mail]
    })
    return {
      records: dropped.map(id => ({ subject: MAIL.id, id, record: "removed" as const })),
      aiEditTickets: ticketsOnRemoved(ctx.catalog, gone, "limit").map(t => ({ ...t, subject: MAIL.id })),
    }
  },
}
