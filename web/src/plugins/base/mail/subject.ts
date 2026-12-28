// 郵便箱: 郵便のレコードの種類（対象の定義 mail）と、郵便を 1 通足すアクションが使う処理（上限で古い郵便を消すのは limit.ts）
import { type Actor, isAI, isPairedHost, NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import type { ActionContext, Declined, RecordRead } from "../../../core/def/action"
import { NO_NAME } from "../../../core/entry-titles"
import { idInText } from "../../../core/id-in-text"
import type { RecordReader } from "../../../core/record-source"
import { parsedRecord } from "../../../core/record-source"
import { NO_RECORD, type Records } from "../../../core/records"
import { sameData } from "../../../core/same"
import { kit } from "../kit"
import { PARTICIPANT, readsParticipantsIn, WORKROOM } from "../participant"
import { workroomInRecords } from "../participant/workroom"
import { freshId } from "../utils/ids"
import { indexKeyRowsIn } from "../utils/index-key-rows"
import { letterCarryFiles } from "./attachment"
import {
  checkMail,
  isRecordPlace,
  MAIL_ORDER_SCOPE,
  type Mail,
  MailSchema,
  mailsInOrder,
  placeId,
  recordPlaceKinds,
} from "./mail"
import { isAsk, proposalOf, proposedEntry, unsettled } from "./proposal-props"
import { shownImagesOf } from "./shown"

// 郵便のレコードの種類。AI は read_records で読む: 一覧は新しい順に 20 通（題と、種類・送り手・送り手が AI か人か・届いた時点・行き先・既読の 2 つ）、中身（props）は id を指して読む
export const MAIL = kit.defineSubject({
  id: "mail",
  title: "Mail",
  aiDescription: `A letter in the user's mailbox (send one with ${kit.name("mail-send")}). Its lines in the list have mail (the kind of letter), from, senderKind (ai: an AI sent it; user: a person did; matomezu: matomezu itself did, such as a wait nudge), fromHost (when the user of a paired host wrote it: that host's id; list_workrooms names the hosts), sentAt, to (the place it points at), seenAt (when the user opened the letter, or handled it from the notice beside its sender in the participant list; left out: not yet), visitedAt (when the user saw the place it points at; left out: not yet) and brief (a line that tells the letter apart). Its props (title and body, and more for some kinds) come with id or ids. Index keys: seenAt (where {seenAt: {is: absent}} lists the letters the user has neither opened nor handled from the notice yet), visitedAt, to (the id of the book or the record it points at; {to: {is: present}, visitedAt: {is: absent}} lists the letters whose place the user has not seen yet) and order (the number it arrived as).`,
  numbered: true,
  // どのプラグインのアクションも writes に書ける。足す・直すのは自分のプラグインが定義した種類の郵便だけ（認可ステップ mail-kind-owner。owner.ts）
  writableBy: "any",
  record: MailSchema,
  // 伝言などは、手紙それ自身（郵便箱の行）に付く
  annotations: { anchors: m => [m.id] },
  // 郵便の種類が機能台帳にあり、その形にも合うか
  check: (record, catalog) => checkMail(catalog, record),
  // 郵便が添えた画像（種類の shown が答える。郵便を消せば、ほかから指されない画像は次の起動で消える）
  assetsOf: (record, catalog) => shownImagesOf(catalog, record),
  carryFilesOf: letterCarryFiles,
  // 届いた順の番号、利用者が見た時点（見ていなければ無い）、行き先を見た時点（見ていなければ無い）、行き先が名指す物（ブック・バインダ・ページ・レコード）の id（行き先が無ければ無い）
  keys: {
    order: { type: "number", of: m => m.order },
    seenAt: { type: "text", of: m => m.seenAt },
    visitedAt: { type: "text", of: m => m.visitedAt },
    to: { type: "text", of: m => (m.to === undefined ? undefined : placeId(m.to)) },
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
      if (!mail || !p || !unsettled(p)) return []
      const what = isAsk(p)
        ? `asking the user to allow ${p.asked.action}`
        : `on ${p.book ? "book" : "page"} ${idInText(proposedEntry(p))}`
      return [`- mail ${idInText(mail.id)} "${p.title}" ${what}`]
    })
    return lines.length > 0
      ? `Change proposal mails your workroom sent that the user has not applied yet:\n${lines.join("\n")}`
      : undefined
  },
})

// 郵便を 1 通足すアクションが読む物: 今ある郵便全部の、索引キーだけ（上限で消す古い郵便と、重ならない id を決めるのに使う。本文は読まない）
export const READS_MAILBOX_KEYS = () => [{ subject: MAIL.id, where: [], keysOnly: true as const }]

// 参加済みの AI から送るときは、送り手をワークルームとそこに入っている参加者から引く
export function readsMailSender(actor: Actor): readonly RecordRead[] {
  const mailbox = READS_MAILBOX_KEYS()
  const roomId = workroomOfActor(actor)
  if (roomId === NO_WORKROOM) return mailbox
  return [...mailbox, readsParticipantsIn(roomId), { subject: WORKROOM.id, id: roomId }]
}

// 書庫が対象のアクションが郵便を足すときに readsSubjects に書く種類: 郵便と、送り手を引く参加者とワークルーム
export const MAIL_SENDER_SUBJECTS: readonly string[] = [MAIL.id, PARTICIPANT.id, WORKROOM.id]

// 郵便の送り手のワークルームの今の名前を引くアクションが読む物（どのワークルームかは郵便の中身で決まるので、全部）
export const READS_MAIL_SENDER_ROOMS = (): readonly RecordRead[] => [{ subject: WORKROOM.id, where: [] }]

// ワークルーム id の今の名前（readsMailSender か READS_MAIL_SENDER_ROOMS で読んでいなければ NO_NAME）
export const workroomNameIn = (ctx: ActionContext, id: string): string | typeof NO_NAME => {
  const room = workroomInRecords(ctx.records, id)
  return room === NO_RECORD ? NO_NAME : room.name
}

// ワークルーム roomId（そのレコード record）に入っている参加者 participants がちょうど 1 人なら、その送り手の印
function senderMark(roomId: string, participants: readonly string[], record: unknown): Mail["sender"] {
  const room = parsedRecord(WORKROOM, record)
  const participant = participants[0]
  if (!participant || participants.length !== 1 || room === NO_RECORD) return undefined
  return { participant, workroom: roomId }
}

// アクター actor の送り手の印を、読み口 read（MAIL_SENDER_SUBJECTS の種類を読める物）から引く
function mailSenderIn(actor: Actor, read: RecordReader): Mail["sender"] {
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

// アクターの送り手の印を、アクションの reads（readsMailSender）が読んだ物から引く
function mailSender(ctx: ActionContext): Mail["sender"] {
  const roomId = workroomOfActor(ctx.actor)
  if (roomId === NO_WORKROOM) return undefined
  const participants = indexKeyRowsIn(ctx, PARTICIPANT.id).flatMap(({ id, keys }) =>
    keys.workroom === roomId && keys.state === "joined" ? [id] : [],
  )
  return senderMark(roomId, participants, ctx.records?.[WORKROOM.id]?.[roomId])
}

// 郵便のレコードを届いた順に並べた郵便箱（画面のフックが読む）。郵便の表が同じ値の間は、並べた物を覚えて使う
const NO_MAILS: readonly Mail[] = []
const mailboxes = new WeakMap<object, readonly Mail[]>()
export function mailboxOf(records: Records): readonly Mail[] {
  const table = records[MAIL.id]
  if (!table) return NO_MAILS
  const hit = mailboxes.get(table)
  if (hit) return hit
  const mailbox = mailsInOrder(Object.values(table))
  mailboxes.set(table, mailbox)
  return mailbox
}

// writes に郵便を書いたアクションの ctx を、mailAdded に渡す形にする（number で郵便の番号を受け取る）
export function mailNumbered(ctx: ActionContext): ActionContext {
  const numberOf = ctx.numberOf
  return numberOf ? { ...ctx, number: scope => numberOf(MAIL.id, scope) } : ctx
}

// 郵便の送り手: アクターが AI か利用者か。ペアリングしたホストが行ったのは、そのホストの利用者が送った 1 通を受けたレシーバーだけで、送り手はそのホストの利用者（fromHost）。
// ほかのペアリングしたホストの行い（その AI が送った 1 通など）は郵便を送らない（null）
function senderOf(ctx: ActionContext): Pick<Mail, "senderKind" | "fromHost"> | null {
  if (!isPairedHost(ctx.actor)) return { senderKind: isAI(ctx.actor) ? "ai" : "user" }
  const from = ctx.received?.from
  return from?.kind === "user" && from.hostId === ctx.actor.hostId
    ? { senderKind: "user", fromHost: from.hostId }
    : null
}

// アクター actor が足した郵便 mail の送り手（senderKind・fromHost・sender）が、senderOf と mailSender が actor から決める物と合うか。read は MAIL_SENDER_SUBJECTS の種類を読める物
// （ペアリングしたホストは、受けた 1 通までは見ずに、そのホストの利用者からとだけ確かめる）
export function senderFits(actor: Actor, mail: Mail, read: RecordReader): boolean {
  const kind = isPairedHost(actor)
    ? mail.senderKind === "user" && mail.fromHost === actor.hostId
    : mail.senderKind === (isAI(actor) ? "ai" : "user") && mail.fromHost === undefined
  return kind && sameData(mail.sender, mailSenderIn(actor, read))
}

// 足す郵便の中身（id・届いた順の番号・送り手の印は、足すときに決める）
export type NewMail = Omit<Mail, "id" | "order" | "sender" | "senderKind" | "fromHost">

// 郵便を 1 通足すアクションが返す、足す郵便（id と届いた順の番号を振り、送り手をアクターから決める〈senderOf〉）。base 以外のプラグインも使う
// （郵便を宛先か writes に書き、自分のプラグインが定義した種類の郵便だけを足せる。owner.ts）。上限を超えた古い郵便は、base のフォローステップが同じ書き込みで消す（limit.ts）。
// 郵便を writes に書いたアクションは、ctx の number を、郵便の番号を受け取る形（mailNumbered）にして渡す。重ならない id と送り手の印を決めるのに読む物は、
// レコードが対象のアクションなら reads に readsMailSender の答えを（アクターがワークルームの AI でなければ READS_MAILBOX_KEYS だけでよい）、書庫が対象のアクションなら readsSubjects に MAIL_SENDER_SUBJECTS を書く。
// 番号を受け取れない・送り手が決まらない・行き先のレコードの種類をどのスクリーンも見せないなら、理由を添えて断る
export function mailAdded(ctx: ActionContext, mail: NewMail): { next: Mail } | Declined {
  return mailAddedFrom(ctx, mail, senderOf(ctx))
}

// 送り手が matomezu の郵便を 1 通足す（base の待ち催促だけが使う。アクターがこのホストの利用者のときだけ。ペアリングしたホストやAIが行えば断る）
export function matomezuMailAdded(ctx: ActionContext, mail: NewMail): { next: Mail } | Declined {
  if (isPairedHost(ctx.actor) || isAI(ctx.actor)) return { declined: "only matomezu itself sends this mail" }
  return mailAddedFrom(ctx, mail, { senderKind: "matomezu" })
}

// 使い方のツアーのために、練習用の AI sender（participant/tour-ai.ts が作った参加者とワークルーム）から届いた郵便を 1 通足す（ツアー用データを作る base のアクションだけが使う。行うのは利用者なので、
// 送り手をアクターからは決められない）。窓の中だけの書き込みの間でなければ断る
export function tourMailAdded(
  ctx: ActionContext,
  sender: NonNullable<Mail["sender"]>,
  mail: NewMail,
): { next: Mail } | Declined {
  if (!ctx.inWindowOnly) return { declined: "this mail is added only during a usage tour" }
  return mailAddedFrom(ctx, mail, { senderKind: "ai", sender })
}

// 使い方のツアーのために、人から届いた郵便を 1 通足す（送り手の名前は mail の from。ペアリングしたホストの印は付けない）。窓の中だけの書き込みの間でなければ断る
export function tourPersonMailAdded(ctx: ActionContext, mail: NewMail): { next: Mail } | Declined {
  if (!ctx.inWindowOnly) return { declined: "this mail is added only during a usage tour" }
  return mailAddedFrom(ctx, mail, { senderKind: "user" })
}

// 送り手 from（null なら断る）で郵便を 1 通足す。送り手の印は、from に在ればそれ、無ければアクターから引く。送り手を決めるのは mailAdded・matomezuMailAdded・tourMailAdded・tourPersonMailAdded だけ
function mailAddedFrom(
  ctx: ActionContext,
  mail: NewMail,
  from: Pick<Mail, "senderKind" | "fromHost" | "sender"> | null,
): { next: Mail } | Declined {
  if (mail.to && isRecordPlace(mail.to) && !recordPlaceKinds(ctx.catalog).has(mail.to.kind))
    return { declined: `to.kind ${mail.to.kind} is not a kind of record a screen shows, so the user cannot open it` }
  if (!ctx.number)
    return { declined: "the mail got no number; this is a fault of the action, not of the request: tell the user" }
  if (!from) return { declined: "a paired host sends mail only as its own user, and this did not come from its user" }
  const { find, record } = ctx
  const mailbox = (find ? find(MAIL.id, []) : indexKeyRowsIn(ctx, MAIL.id)) as readonly { id: string }[]
  const id = freshId(
    ctx.newId,
    mailbox.map(m => m.id),
  )
  const ofActor = () => (find && record ? mailSenderIn(ctx.actor, { find, record }) : mailSender(ctx))
  const sender = from.sender ?? (from.senderKind === "matomezu" ? undefined : ofActor())
  const next: Mail = {
    ...mail,
    id,
    order: ctx.number(MAIL_ORDER_SCOPE),
    ...from,
    ...(sender ? { sender } : {}),
  }
  return { next }
}
