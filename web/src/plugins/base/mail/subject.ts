// 郵便箱: 郵便のレコードの種類（対象の定義 mail）と、郵便を 1 通足すアクションが使う処理（上限を守って古い郵便を消す）
import { type Actor, isAI, isPairedHost, NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import type {
  ActionContext,
  AIEditTicketChange,
  Declined,
  LibraryAIEditTicketChange,
  RecordRead,
} from "../../../core/def/action"
import { idInText } from "../../../core/id-in-text"
import { inOrder } from "../../../core/record-keys"
import type { RecordReader } from "../../../core/record-source"
import { NO_RECORD, RECORDS_MAX, type Records } from "../../../core/records"
import { kit } from "../kit"
import { PARTICIPANT, readsParticipantsIn, WORKROOM } from "../participant"
import { freshId } from "../utils/ids"
import { indexKeyRowsIn } from "../utils/index-key-rows"
import {
  checkMail,
  isRecordPlace,
  MAIL_ORDER_SCOPE,
  type Mail,
  MailSchema,
  mailsInOrder,
  recordPlaceKinds,
} from "./mail"
import { proposalOf, unsettled } from "./proposal-props"
import { ticketsOnRemoved } from "./removed"
import { shownImagesOf } from "./shown"

// 郵便のレコードの種類。AI は read_records で読む: 一覧は新しい順に 20 通（題と、種類・送り手・送り手が AI か人か・届いた時点・行き先・既読の 2 つ）、中身（props）は id を指して読む
export const MAIL = kit.defineSubject({
  id: "mail",
  title: "Mail",
  aiDescription:
    "A letter in the user's mailbox (send one with mail-send). Its lines in the list have mail (the kind of letter), from, senderKind (ai: an AI sent it; user: a person did), fromHost (when the user of a paired host wrote it: that host's id; list_workrooms names the hosts), sentAt, to (the place it points at), seenAt (when the user opened the letter, or handled it from the notice beside its sender in the participant list; left out: not yet), visitedAt (when the user saw the place it points at; left out: not yet) and brief (a line that tells the letter apart). Its props (title and body, and more for some kinds) come with id or ids. Index keys: seenAt (where {seenAt: {is: absent}} lists the letters the user has neither opened nor handled from the notice yet), visitedAt, to (the id of the book or the record it points at; {to: {is: present}, visitedAt: {is: absent}} lists the letters whose place the user has not seen yet) and order (the number it arrived as).",
  numbered: true,
  // 郵便の種類を定義したプラグインのアクションは、writes に書いて郵便を書ける（書けるのは自分の種類の郵便だけ。認可ステップ own-mail）
  writableBy: { definersOf: "mails" },
  record: MailSchema,
  // 郵便の種類が機能台帳にあり、その形にも合うか
  check: (record, catalog) => checkMail(catalog, record),
  // 郵便が添えた画像（種類の shown が答える。郵便を消せば、ほかから指されない画像は次の起動で消える）
  assetsOf: (record, catalog) => shownImagesOf(catalog, record),
  // 届いた順の番号、利用者が見た時点（見ていなければ無い）、行き先を見た時点（見ていなければ無い）、行き先のブックかレコードの id（行き先が無ければ無い）
  keys: {
    order: { type: "number", of: m => m.order },
    seenAt: { type: "text", of: m => m.seenAt },
    visitedAt: { type: "text", of: m => m.visitedAt },
    to: { type: "text", of: m => (m.to === undefined ? undefined : isRecordPlace(m.to) ? m.to.id : m.to.book) },
  },
  aiList: { order: { key: "order", dir: "desc" }, limit: 20 },
  // 一覧の題は、郵便の種類が答えた 1 行（種類が機能台帳に無い・形が合わない・答えなければ無し）
  aiBrief: (m, ctx) => {
    const def = ctx.catalog.mails.get(m.mail)
    return def?.aiBrief !== undefined && def.props.safeParse(m.props).success ? def.aiBrief(m.props) : ""
  },
  aiRow: m => ({
    mail: m.mail,
    from: m.from,
    senderKind: m.senderKind,
    ...(m.fromHost ? { fromHost: m.fromHost } : {}),
    sentAt: m.sentAt,
    ...(m.to ? { to: m.to } : {}),
    ...(m.seenAt ? { seenAt: m.seenAt } : {}),
    ...(m.visitedAt ? { visitedAt: m.visitedAt } : {}),
  }),
  // 参加した AI に、そのワークルームが送り、利用者がまだ反映していない変更提案郵便を添える
  aiJoinedWorkroomReads: [kit.name("mail")],
  aiJoinedWorkroom: (workroom, read) => {
    const lines = read.find(kit.name("mail"), []).flatMap(r => {
      const mail = MailSchema.safeParse(r).data
      const p = mail?.sender?.workroom === workroom ? proposalOf(mail) : undefined
      return mail && p && unsettled(p) ? [`- mail ${idInText(mail.id)} "${p.title}" on book ${idInText(p.book)}`] : []
    })
    return lines.length > 0
      ? `Change proposal mails your workroom sent that the user has not applied yet:\n${lines.join("\n")}`
      : undefined
  },
})

// 郵便を 1 通足すアクションが読む物: 今ある郵便全部の、索引キーだけ（上限で消す古い郵便と、重ならない id を決めるのに使う。本文は読まない）
export const READS_MAILBOX_KEYS = () => [{ subject: MAIL.id, where: [], keysOnly: true as const }]

// 参加済みの AI から送るときは、送り手と鳥の配色をワークルームから引く
export function readsMailSender(actor: Actor): readonly RecordRead[] {
  const mailbox = READS_MAILBOX_KEYS()
  const roomId = workroomOfActor(actor)
  if (roomId === NO_WORKROOM) return mailbox
  return [...mailbox, readsParticipantsIn(roomId), { subject: WORKROOM.id, id: roomId }]
}

// 書庫が対象のアクションが郵便を足すときに readsSubjects に書く種類: 郵便と、送り手を引く参加者とワークルーム
export const MAIL_SENDER_SUBJECTS: readonly string[] = [MAIL.id, PARTICIPANT.id, WORKROOM.id]

// ワークルーム roomId（そのレコード record）に入っている参加者 participants がちょうど 1 人なら、その送り手の印
function senderMark(roomId: string, participants: readonly string[], record: unknown): Mail["sender"] {
  const room = WORKROOM.record.safeParse(record)
  const participant = participants[0]
  if (!participant || participants.length !== 1 || !room.success) return undefined
  const { bird, palette } = room.data
  return { participant, workroom: roomId, bird, ...(palette ? { palette } : {}) }
}

// 行った者 actor の送り手の印を、読み口 read（MAIL_SENDER_SUBJECTS の種類を読める物）から引く
export function mailSenderIn(actor: Actor, read: RecordReader): Mail["sender"] {
  const roomId = workroomOfActor(actor)
  if (roomId === NO_WORKROOM) return undefined
  const participants = read.find(PARTICIPANT.id, [
    { key: "workroom", eq: roomId },
    { key: "state", eq: "joined" },
  ]) as readonly { id: string }[]
  return senderMark(
    roomId,
    participants.map(p => p.id),
    read.record(WORKROOM.id, roomId),
  )
}

// 行った者の送り手の印を、アクションの reads（readsMailSender）が読んだ物から引く
function mailSender(ctx: ActionContext): Mail["sender"] {
  const roomId = workroomOfActor(ctx.actor)
  if (roomId === NO_WORKROOM) return undefined
  const participants = indexKeyRowsIn(ctx, PARTICIPANT.id).flatMap(({ id, keys }) =>
    keys.workroom === roomId && keys.state === "joined" ? [id] : [],
  )
  return senderMark(roomId, participants, ctx.records?.[WORKROOM.id]?.[roomId])
}

// 郵便箱の 1 通の、索引キーから分かる所（届いた順に並べた物）
interface MailKeys {
  id: string
  seen: boolean
}

// 郵便のレコードを届いた順に並べた郵便箱（画面のフックが読む）
export const mailboxOf = (records: Records): readonly Mail[] => mailsInOrder(Object.values(records[MAIL.id] ?? {}))

// 郵便箱に残す、いちばん多い数。超えたら、見た郵便のうち古い物から消す（見ていない郵便しか無ければ、古い物から）
const MAILBOX_LIMIT = 200

// 郵便箱 mailbox（届いた順）を上限までにするために消す郵便の id（アクション 1 回で変えられる数を超えない）
export function overLimit(mailbox: readonly MailKeys[]): readonly string[] {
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

// 郵便の送り手: 行った者が AI か利用者か。ペアリングしたホストが行ったのは、そのホストの利用者が送った 1 通を受けたレシーバーだけで、送り手はそのホストの利用者（fromHost）。
// ほかのペアリングしたホストの行い（その AI が送った 1 通など）は郵便を送らない（null）
function senderOf(ctx: ActionContext): Pick<Mail, "senderKind" | "fromHost"> | null {
  if (!isPairedHost(ctx.actor)) return { senderKind: isAI(ctx.actor) ? "ai" : "user" }
  const from = ctx.received?.from
  return from?.kind === "user" && from.hostId === ctx.actor.hostId
    ? { senderKind: "user", fromHost: from.hostId }
    : null
}

// 足す郵便の中身（id・届いた順の番号・送り手の印は、足すときに決める）
export type NewMail = Omit<Mail, "id" | "order" | "sender" | "senderKind" | "fromHost">

// 郵便が対象のアクション（mail-send・proposal-send・mail-receive）が返す物: 足す郵便（id と届いた順の番号を振り、送り手を行った者から決める〈senderOf〉）と、上限を守るために消す古い郵便と、
// 消す郵便の種類が答えた AI 編集チケットの変え方（removed.ts。足す郵便のアクションが返す aiEditTickets に入れる）。
// 今ある郵便は、索引キーだけを ctx.keys から読み（アクションの reads に READS_MAILBOX_KEYS を書く）、消す郵便だけ中身を ctx.record で読む。
// 番号を受け取れない・送り手が決まらない・行き先のレコードの種類をどのスクリーンも見せないなら、理由を添えて断る
export function mailMade(ctx: ActionContext, mail: NewMail): MadeMail | Declined {
  const mailbox = inOrder(indexKeyRowsIn(ctx, MAIL.id), { key: "order", dir: "asc" }).map(m => ({
    id: m.id,
    seen: m.keys.seenAt !== undefined,
  }))
  return madeIn(ctx, mail, mailbox, mailSender(ctx))
}

interface MadeMail {
  next: Mail
  others: readonly { id: string; record: "removed" }[]
  aiEditTickets: readonly AIEditTicketChange[]
}

// 郵便箱 mailbox（届いた順）に、送り手の印 sender の郵便 mail を足す（mailMade の中身）
function madeIn(
  ctx: ActionContext,
  mail: NewMail,
  mailbox: readonly MailKeys[],
  sender: Mail["sender"],
): MadeMail | Declined {
  if (mail.to && isRecordPlace(mail.to) && !recordPlaceKinds(ctx.catalog).has(mail.to.kind))
    return { declined: `to.kind ${mail.to.kind} is not a kind of record a screen shows, so the user cannot open it` }
  const from = senderOf(ctx)
  if (!ctx.number)
    return { declined: "the mail got no number; this is a fault of the action, not of the request: tell the user" }
  if (!from) return { declined: "a paired host sends mail only as its own user, and this did not come from its user" }
  const id = freshId(
    ctx.newId,
    mailbox.map(m => m.id),
  )
  const next: Mail = {
    ...mail,
    id,
    order: ctx.number(MAIL_ORDER_SCOPE),
    ...from,
    ...(sender ? { sender } : {}),
  }
  const dropped = overLimit([...mailbox, { id, seen: false }])
  const gone = dropped.flatMap(id => {
    const mail = ctx.record?.(MAIL.id, id)
    return mail === undefined || mail === NO_RECORD ? [] : [mail as Mail]
  })
  return {
    next,
    others: dropped.map(id => ({ id, record: "removed" as const })),
    aiEditTickets: ticketsOnRemoved(ctx.catalog, gone, "limit"),
  }
}

// ほかの種類のレコードか書庫が対象のアクションが、writes に郵便を書いて郵便を 1 通足すときに返す物: 足した郵便の id と、others に足す変え方（足す郵便と、上限を守るために消す古い郵便）と、
// aiEditTickets に足す変え方（郵便の種類のチケット）。レコードが対象のアクションは reads に readsMailSender の答えを、書庫が対象のアクションは readsSubjects に MAIL_SENDER_SUBJECTS を書く
export function mailAdded(
  ctx: ActionContext,
  mail: NewMail,
):
  | {
      id: string
      others: readonly { subject: typeof MAIL.id; id: string; record: Mail | "removed" }[]
      aiEditTickets: readonly LibraryAIEditTicketChange[]
    }
  | Declined {
  const { numberOf, find, record } = ctx
  if (!numberOf || (!ctx.keys?.[MAIL.id] && !(find && record)))
    return {
      declined: `the action does not write and read ${MAIL.id} (writes, and reads with readsMailSender or readsSubjects with MAIL_SENDER_SUBJECTS); this is a fault of the action, not of the request: tell the user`,
    }
  const numbered = { ...ctx, number: (scope: string) => numberOf(MAIL.id, scope) }
  const made =
    find && record
      ? madeIn(
          numbered,
          mail,
          mailsInOrder(find(MAIL.id, [])).map(m => ({ id: m.id, seen: m.seenAt !== undefined })),
          mailSenderIn(ctx.actor, { find, record }),
        )
      : mailMade(numbered, mail)
  if ("declined" in made) return made
  return {
    id: made.next.id,
    others: [
      { subject: MAIL.id, id: made.next.id, record: made.next },
      ...made.others.map(m => ({ subject: MAIL.id, ...m })),
    ],
    aiEditTickets: made.aiEditTickets.map(t => ({ ...t, subject: MAIL.id })),
  }
}
