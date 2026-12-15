// 郵便の種類を定義したプラグインの書き込み: 郵便（対象の定義 mail）は writableBy: "any" で、どのプラグインのアクションも writes に書けるが、
// base 以外のプラグインのアクションが足せる・直せるのは、そのプラグインが定義した種類の郵便だけで、直せるのはその種類が決める中身（props）だけ。消せない。
// 番号と送り手は、base の入口の mailAdded（送り手が matomezu の物は matomezuMailAdded、練習用の AI の物は tourMailAdded、ツアー用の人からの物は tourPersonMailAdded）が振る（subject.ts）。足すときは、送り手がアクターと合い、今ある郵便の後ろに届き、見た印（seenAt・visitedAt）が無い事を確かめる
import type { PermissionCheck, PermissionInput } from "../../../core/def/permission"
import { splitId } from "../../../core/names"
import { NO_RECORD, REMOVED } from "../../../core/records"
import { sameData } from "../../../core/same"
import { QUESTION_MAIL } from "../answer-sheet/question-mail"
import { kit } from "../kit"
import { BASE_ID } from "../utils/plugin-id"
import type { Mail } from "./mail"
import { MAIL, MAIL_SENDER_SUBJECTS, senderFits } from "./subject"

// 確かめ c が、行ったアクションのプラグインに許した郵便の書き込みか（base のアクションと、郵便でないレコードは問わない）
function keepsOwnKind(c: PermissionCheck, input: PermissionInput): boolean {
  if (c.kind !== "record" || c.subject !== MAIL.id) return true
  const plugin = splitId(c.action.id).owner
  if (plugin === BASE_ID) return true
  if (c.after === REMOVED) return false
  const after = c.after as Mail
  // アンサーシートを開くアクションが同じ書き込みで足すクエスチョン郵便は、認可ステップ sheet-opened-by-asker が確かめる（送り手と届く順はここでも）
  const own = (m: Mail) => splitId(m.mail).owner === plugin || (m.mail === QUESTION_MAIL.id && c.before === NO_RECORD)
  if (!own(after)) return false
  if (c.before === NO_RECORD)
    return (
      senderFits(c.actor, after, input.read) &&
      (input.read.find(MAIL.id, []) as readonly Mail[]).every(m => m.order < after.order) &&
      after.seenAt === undefined &&
      after.visitedAt === undefined
    )
  const before = c.before as Mail
  return own(before) && sameData({ ...before, props: undefined }, { ...after, props: undefined })
}

export const MAIL_KIND_OWNER = kit.definePermission({
  id: "mail-kind-owner",
  title: "A plugin writes only its own kind of mail",
  aiDescription:
    "an action of a plugin other than base adds or changes only mail of a kind that plugin defines, changes only what the kind decides (props), and removes none; mail it adds is sent as who did the action and comes after the mail that is there.",
  readsSubjects: () => MAIL_SENDER_SUBJECTS,
  denies: () => false,
  keeps: keepsOwnKind,
})
