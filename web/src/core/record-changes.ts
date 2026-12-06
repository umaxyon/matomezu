// アクションが変えるレコードを集める: 行う前に確かめる組（recordChanges）と、記録する変わり（otherChanges）。
// ほかのレコード others の種類を省いたときに宛先の種類を当てる決まりは、ここにまとめる

import type { ActionContext, ActionDef, OtherRecord } from "./def/action"
import { type RecordSource, sourceIn } from "./record-source"
import { NO_RECORD, RECORDS_MAX, REMOVED, type RecordChange } from "./records"

// レコードか書庫が対象のアクションが変えるレコードの、種類 subject と id と、前 now と後 next の組（宛先 target の 1 件〈書庫が対象なら無い〉と、ほかの others）。
// others の種類は、省けば宛先と同じ種類で、別の種類はアクションの writes に書いた種類だけ（書いていなければ null）。
// others の前は、読み口から引く（読み口の無い文脈なら、ctx.records のその種類から引き、それも無ければ others は断る）。
// 同じ（種類, id）を 2 度変える・合わせて RECORDS_MAX 件を超えるなら null
export function recordChanges(
  ctx: ActionContext,
  action: ActionDef,
  target: { subject: unknown; next: unknown } | undefined,
  others: readonly OtherRecord<never>[],
): { subject: string; id: string; now: unknown; next: unknown }[] | null {
  if (others.length + (target ? 1 : 0) > RECORDS_MAX) return null
  const kindOf = action.target
  const source = sourceIn(ctx)
  const own = target ? (target.next === REMOVED ? target.subject : target.next) : NO_RECORD
  const ownId = own !== NO_RECORD && typeof own === "object" && own !== null ? String((own as { id?: unknown }).id) : ""
  const seen = new Set<string>(ownId === "" ? [] : [`${kindOf}\n${ownId}`])
  const changes: { subject: string; id: string; now: unknown; next: unknown }[] = target
    ? [{ subject: kindOf, id: ownId, now: target.subject, next: target.next }]
    : []
  for (const o of others) {
    // 書庫が対象のアクションは、種類を省けない（宛先の種類が無い）
    if (!target && o.subject === undefined) return null
    const kind: string = o.subject ?? kindOf
    if (kind !== kindOf && !(action.writes as readonly string[] | undefined)?.includes(kind)) return null
    const table = source ? undefined : ctx.records?.[kind]
    if (table === undefined && !source) return null
    const key = `${kind}\n${o.id}`
    if (seen.has(key)) return null
    seen.add(key)
    const now = (source ? source.byId(kind, o.id) : table?.[o.id]) ?? NO_RECORD
    // 作るレコードは、変更の id と record の id が同じ
    if (now === NO_RECORD && o.record !== REMOVED && (o.record as { id?: unknown } | null)?.id !== o.id) return null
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
