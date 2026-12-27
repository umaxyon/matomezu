// アクションが変えるレコードを集める: 行う前に確かめる組（recordChanges）と、記録する変わり（otherChanges）。
// ほかのレコード others の種類を省いたときに宛先の種類を当てる決まりは、ここにまとめる

import type { ActionContext, ActionDef, OtherRecord } from "./def/action"
import { idInText } from "./id-in-text"
import { type RecordSource, sourceIn } from "./record-source"
import { NO_RECORD, RECORDS_MAX, REMOVED, type RecordChange, recordKeyOf } from "./records"

// レコードか書庫が対象のアクションが変えるレコードの、種類 subject と id と、前 now と後 next の組（宛先 target の 1 件〈書庫が対象なら無い〉と、ほかの others）。
// others の種類は、省けば宛先と同じ種類で、別の種類はアクションの writes に書いた種類だけ（書いていなければ null）。
// others の前は、読み口から引く（読み口の無い文脈なら、ctx.records のその種類から引き、それも無ければ others は断る）。
// 同じ（種類, id）を 2 度変える・合わせて RECORDS_MAX 件を超えるなどで組めなければ、何が合わないか（why。アクションの名前に続く英語の文。フォローステップの断りと同じ言い方）
export function recordChanges(
  ctx: ActionContext,
  action: ActionDef,
  target: { subject: unknown; next: unknown } | undefined,
  others: readonly OtherRecord<never>[],
): { subject: string; id: string; now: unknown; next: unknown }[] | { why: string } {
  if (others.length + (target ? 1 : 0) > RECORDS_MAX) return { why: `changes more than ${RECORDS_MAX} records` }
  const kindOf = action.target
  const source = sourceIn(ctx)
  const own = target ? (target.next === REMOVED ? target.subject : target.next) : NO_RECORD
  const ownId = own !== NO_RECORD && typeof own === "object" && own !== null ? String((own as { id?: unknown }).id) : ""
  const seen = new Set<string>(ownId === "" ? [] : [recordKeyOf({ subject: kindOf, id: ownId })])
  const changes: { subject: string; id: string; now: unknown; next: unknown }[] = target
    ? [{ subject: kindOf, id: ownId, now: target.subject, next: target.next }]
    : []
  for (const o of others) {
    // 書庫が対象のアクションは、種類を省けない（宛先の種類が無い）
    if (!target && o.subject === undefined)
      return { why: `changes ${idInText(o.id)} without its kind (an action on the library names the kind)` }
    const kind: string = o.subject ?? kindOf
    if (kind !== kindOf && !(action.writes as readonly string[] | undefined)?.includes(kind))
      return { why: `changes ${kind}, which it does not write` }
    const table = source ? undefined : ctx.records?.[kind]
    if (table === undefined && !source) return { why: `changes ${kind}, which cannot be read here` }
    const key = recordKeyOf({ subject: kind, id: o.id })
    if (seen.has(key)) return { why: `changes ${kind} ${idInText(o.id)} twice` }
    seen.add(key)
    const now = (source ? source.byId(kind, o.id) : table?.[o.id]) ?? NO_RECORD
    // 作るレコードは、変更の id と record の id が同じ
    if (now === NO_RECORD && o.record !== REMOVED && (o.record as { id?: unknown } | null)?.id !== o.id)
      return { why: `makes ${kind} ${idInText(o.id)} with another id in the record` }
    changes.push({ subject: kind, id: o.id, now, next: o.record })
  }
  return changes
}

// run が返したほかのレコード others（種類を省いた物は target の種類。書庫が対象のアクションは省けず、recordChanges が断っている）のうち、
// 読み口 source の今と違う物の変わり
export function otherChanges(
  source: RecordSource,
  target: string | undefined,
  others: readonly OtherRecord<never>[],
): RecordChange[] {
  return others.flatMap(o => {
    const kind = o.subject ?? target
    if (kind === undefined) return []
    const had = source.byId(kind, o.id)
    return (o.record === REMOVED ? had === undefined : o.record === had)
      ? []
      : [{ subject: kind, id: o.id, record: o.record as unknown }]
  })
}
