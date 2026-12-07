// 郵便の認可ステップ: base のほかのプラグインのアクションが書けるのは、そのプラグインが定義した種類の郵便だけ（ほかの種類の郵便は、郵便箱の上限で消える物だけ消せる）。
// 既読（見た時点と行き先を見た時点）を付けるのは利用者だけ
import { isAI, isPairedHost } from "../../../core/actor"
import type { PermissionCheck, PermissionInput } from "../../../core/def/permission"
import { splitId } from "../../../core/names"
import { NO_RECORD, REMOVED } from "../../../core/records"
import { kit } from "../kit"
import { type Mail, mailsInOrder } from "./mail"
import { MAIL, overLimit } from "./subject"

// 確かめの前か後の値 value の郵便（作った郵便の前と、消した郵便の後は無い）
const mailIn = (value: unknown): Mail | undefined =>
  value === NO_RECORD || value === REMOVED ? undefined : (value as Mail)

// 郵便 id が、行う前の郵便箱にこのアクションの足した郵便を重ねた並びで、上限を超えて消える物か
function droppedByLimit(id: string, input: PermissionInput): boolean {
  const before = input.read.find(MAIL.id, []) as readonly Mail[]
  const had = new Set(before.map(m => m.id))
  const added = (input.readAfter.find(MAIL.id, []) as readonly Mail[]).filter(m => !had.has(m.id))
  const mailbox = mailsInOrder([...before, ...added])
  return overLimit(mailbox.map(m => ({ id: m.id, seen: m.seenAt !== undefined }))).includes(id)
}

function keepsOwnMail(c: PermissionCheck, input: PermissionInput): boolean {
  if (c.kind !== "record" || c.subject !== MAIL.id) return true
  const owner = splitId(c.action.id).owner
  if (owner === splitId(MAIL.id).owner) return true
  const before = mailIn(c.before)
  const after = mailIn(c.after)
  const own = [before, after].every(m => m === undefined || splitId(m.mail).owner === owner)
  if (!own) return before !== undefined && after === undefined && droppedByLimit(before.id, input)
  const byUser = !isAI(c.actor) && !isPairedHost(c.actor)
  return byUser || !after || (after.seenAt === before?.seenAt && after.visitedAt === before?.visitedAt)
}

export const OWN_MAIL = kit.definePermission({
  id: "own-mail",
  title: "A plugin writes only its own kinds of mail",
  aiDescription:
    "an action of a plugin writes only mail of the kinds that plugin defines, and only the user marks mail as seen: this is a fault of the action, not of the request, so tell the user",
  readsSubjects: () => [MAIL.id],
  denies: () => false,
  keeps: keepsOwnMail,
})
