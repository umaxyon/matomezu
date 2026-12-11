// アクションを行った結果に、消えた物で結び付きが無くなった物の片付けを足す（同じ書き込みで行う。認可ステップと編集ロックに止められるかは、片付けごとに）: 結び付く物が無くなったレコードのアノテーション・消えたワークルームを送り先に持つアノテーション・消えたページとフォルダに結び付くレコード・消えたレコードを指す値

import type { Annotations } from "./annotation"
import type { CoreCatalog } from "./core-catalog"
import { problem, problemText } from "./errors"
import { boundRecordChanges, boundRemovals, workroomRemovals, workroomsGone } from "./mediator"
import type { PerformedIn, World } from "./perform-world"
import { type RecordAnnotationsChange, type RecordAnnotationsOf, recordAnchorsGone } from "./record-annotation"
import { sourceOf } from "./record-source"
import { REMOVED } from "./records"

// 行った結果 done に、変わった・消えたレコードで結び付く物が無くなったアノテーションを外す変わりを足した物（同じ書き込みで外し、認可ステップにも編集ロックにも止められない）
export function withRecordAnchorsGone(catalog: CoreCatalog, world: World, done: PerformedIn): PerformedIn {
  if (!done.ok || !done.records || !world.recordAnnotations) return done
  const changed = new Map((done.recordAnnotations ?? []).map(c => [recordKey(c), c.annotations]))
  const of: RecordAnnotationsOf = (subject, id) =>
    changed.get(recordKey({ subject, id })) ?? world.recordAnnotations?.(subject, id) ?? []
  const gone = recordAnchorsGone(catalog, of, done.records)
  if (gone.length === 0) return done
  const keys = new Set(gone.map(c => recordKey(c)))
  const kept = (done.recordAnnotations ?? []).filter(c => !keys.has(recordKey(c)))
  return { ...done, recordAnnotations: [...kept, ...gone] }
}

// レコードの種類と id の鍵
const recordKey = (c: { subject: string; id: string }) => `${c.subject}\n${c.id}`

// レコードの並びの変わりを、鍵 → 並びにした物
const recordKeyed = (list: readonly RecordAnnotationsChange[]): Annotations =>
  Object.fromEntries(list.map(c => [recordKey(c), c.annotations]))

// 行った結果 done に、消えたワークルームを送り先に持つアノテーション（種類の定義の recipient）を、どのページ・レコード・ブックからも消す変わりを足した物。
// 同じ書き込みで消し、認可ステップにも編集ロックにも止められない。done が同じ書き込みで変えたページのアノテーションは、その後の並びから消す
export function withWorkroomGone(catalog: CoreCatalog, world: World, done: PerformedIn): PerformedIn {
  if (!done.ok) return done
  const gone = workroomsGone(catalog, done.records ?? [])
  if (gone.size === 0) return done
  const all = { ...(world.allAnnotations?.() ?? world.annotations), ...world.annotations, ...done.annotations }
  const removed = workroomRemovals(catalog, all, room => gone.has(room))
  // レコードの物も（done が同じ書き込みで変えたレコードの物は、その後の並びから）
  const allRecords = [...(world.allRecordAnnotations?.() ?? []), ...(done.recordAnnotations ?? [])]
  const keyed = new Map(allRecords.map(c => [recordKey(c), c]))
  const removedOnRecords = Object.entries(
    workroomRemovals(catalog, recordKeyed([...keyed.values()]), room => gone.has(room)),
  ).flatMap(([key, annotations]) => {
    const c = keyed.get(key)
    return c ? [{ subject: c.subject, id: c.id, annotations }] : []
  })
  // ブックの物も
  const allBooks = { ...world.allBookAnnotations?.(), ...done.bookAnnotations }
  const removedOnBooks = workroomRemovals(catalog, allBooks, room => gone.has(room))
  if (Object.keys(removed).length === 0 && removedOnRecords.length === 0 && Object.keys(removedOnBooks).length === 0)
    return done
  const recordAnnotations = [
    ...(done.recordAnnotations ?? []).filter(c => !removedOnRecords.some(r => recordKey(r) === recordKey(c))),
    ...removedOnRecords,
  ]
  return {
    ...done,
    ...(Object.keys(removed).length > 0 ? { annotations: { ...done.annotations, ...removed } } : {}),
    ...(recordAnnotations.length > 0 ? { recordAnnotations } : {}),
    ...(Object.keys(removedOnBooks).length > 0
      ? { bookAnnotations: { ...done.bookAnnotations, ...removedOnBooks } }
      : {}),
  }
}

// 行った結果 done に、完全に消えたページ・フォルダ（バインダ・ブックも）に結び付くレコード（対象の定義の boundEntry）を消す変わりを足した物。
// 同じ書き込みで消し、RECORDS_MAX に数えず、フォローステップは応じない。done が同じ書き込みで直したレコードも消す
export function withBoundGone(
  catalog: CoreCatalog,
  world: World,
  done: Extract<PerformedIn, { ok: true }>,
): PerformedIn {
  const gone = [...Object.entries(done.changes?.pages ?? {}), ...Object.entries(done.changes?.folders ?? {})].flatMap(
    ([id, row]) => (row === REMOVED ? [id] : []),
  )
  const removed = new Map(
    boundRemovals(catalog, world.source ?? sourceOf(world.records), gone).map(c => [recordKey(c), c]),
  )
  if (removed.size === 0) return done
  // 同じ書き込みで直したレコードは、その位置で消す変わりに替え、ほかは後ろに足す
  const records = (done.records ?? []).map(c => {
    const key = recordKey(c)
    const removal = removed.get(key)
    removed.delete(key)
    return removal ?? c
  })
  return { ...done, records: [...records, ...removed.values()] }
}

// 行った結果 done に、消えたレコードを指す値を直す変わり（消えた先の片付け。core/mediator/bound-records.ts）を足した物。
// 同じ書き込みで直し、RECORDS_MAX に数えず、認可ステップにも止められず、フォローステップは応じない。直したレコードは、アクションが自分で変えたレコードと同じに records に入れる
// （followed に入れない。編集ロックは、AI と lockedForUser のアクションだけを断る）
export function withRecordsGone(catalog: CoreCatalog, world: World, done: PerformedIn): PerformedIn {
  if (!done.ok || !(done.records ?? []).some(c => c.record === REMOVED)) return done
  const out = boundRecordChanges(catalog, world.source ?? sourceOf(world.records), done.records ?? [])
  if ("wrongShape" in out)
    return { ok: false, reason: "refused", detail: problemText(problem("E338", { subject: out.wrongShape })) }
  if (out.changes.length === 0) return done
  const fixed = new Map(out.changes.map(c => [recordKey(c), c]))
  // 同じ書き込みで直したレコードは、その位置で直した変わりに替え、ほかは後ろに足す
  const records = (done.records ?? []).map(c => {
    const key = recordKey(c)
    const change = fixed.get(key)
    fixed.delete(key)
    return change ?? c
  })
  return { ...done, records: [...records, ...fixed.values()] }
}
