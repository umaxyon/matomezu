// 郵便の認可ステップ: base のほかのプラグインのアクションが書けるのは、そのプラグインが定義した種類の郵便だけ（ほかの種類の郵便は、郵便箱の上限で消える物だけ消せる）。
// 足す郵便の送り手は行った者で、今ある郵便の後ろに届く。送り手と届いた順は、足したあとは変えない。既読（見た時点と行き先を見た時点）を付けるのは利用者だけ
import { type Actor, isPairedHost, isUser } from "../../../core/actor"
import type { PermissionCheck, PermissionInput } from "../../../core/def/permission"
import { splitId } from "../../../core/names"
import { NO_RECORD, REMOVED } from "../../../core/records"
import { sameData } from "../../../core/same"
import { kit } from "../kit"
import { type Mail, mailsInOrder } from "./mail"
import { MAIL, MAIL_SENDER_SUBJECTS, mailSenderIn, overLimit } from "./subject"

// 確かめの前か後の値 value の郵便（作った郵便の前と、消した郵便の後は無い）
const mailIn = (value: unknown): Mail | undefined =>
  value === NO_RECORD || value === REMOVED ? undefined : (value as Mail)

// 行う前の郵便 before と、行った後の郵便 after と、行う前の郵便箱にこのアクションの足した郵便を重ねた並びで、上限を超えて消える郵便の id（over）
function mailboxesIn(input: PermissionInput) {
  const before = input.read.find(MAIL.id, []) as readonly Mail[]
  const after = input.readAfter.find(MAIL.id, []) as readonly Mail[]
  const had = new Set(before.map(m => m.id))
  const mailbox = mailsInOrder([...before, ...after.filter(m => !had.has(m.id))])
  return { before, after, over: overLimit(mailbox.map(m => ({ id: m.id, seen: m.seenAt !== undefined }))) }
}

// 郵便の送り手の種類（とホスト）が、行った者 actor の物か。ペアリングしたホストが足す郵便の送り手は、そのホストの利用者
function sentBy(mail: Mail, actor: Actor): boolean {
  if (isPairedHost(actor)) return mail.senderKind === "user" && mail.fromHost === actor.hostId
  return mail.senderKind === actor.kind && mail.fromHost === undefined
}

// 足した郵便 mail の送り手が行った者で、今ある郵便の後ろに届き、郵便箱が上限を超えるなら古い郵便を消しているか
function keepsAdded(mail: Mail, actor: Actor, input: PermissionInput): boolean {
  if (!sentBy(mail, actor) || !sameData(mail.sender, mailSenderIn(actor, input.read))) return false
  const { before, after, over } = mailboxesIn(input)
  if (before.some(m => m.order >= mail.order)) return false
  const left = new Set(after.map(m => m.id))
  return over.length === 0 || before.some(m => !left.has(m.id))
}

function keepsOwnMail(c: PermissionCheck, input: PermissionInput): boolean {
  if (c.kind !== "record" || c.subject !== MAIL.id) return true
  const owner = splitId(c.action.id).owner
  if (owner === splitId(MAIL.id).owner) return true
  const before = mailIn(c.before)
  const after = mailIn(c.after)
  const own = [before, after].every(m => m === undefined || splitId(m.mail).owner === owner)
  if (!own) return before !== undefined && after === undefined && mailboxesIn(input).over.includes(before.id)
  if (!after) return true
  if (!isUser(c.actor) && (after.seenAt !== before?.seenAt || after.visitedAt !== before?.visitedAt)) return false
  if (!before) return keepsAdded(after, c.actor, input)
  return (
    after.order === before.order &&
    after.senderKind === before.senderKind &&
    after.fromHost === before.fromHost &&
    sameData(after.sender, before.sender)
  )
}

export const OWN_MAIL = kit.definePermission({
  id: "own-mail",
  title: "A plugin writes only its own kinds of mail",
  aiDescription:
    "an action of a plugin writes only mail of the kinds that plugin defines, sent as who did the action, after the mail that is there, within the limit of the mailbox, and only the user marks mail as seen: this is a fault of the action, not of the request, so tell the user",
  readsSubjects: () => MAIL_SENDER_SUBJECTS,
  denies: () => false,
  keeps: keepsOwnMail,
})
