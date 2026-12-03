// レコードのアノテーション: 対象の定義が足した種類のレコードに結び付くアノテーション（形は core/annotation.ts の Annotation と同じ）。種類と id の組ごとに並びで持つ。
// 結び付く物は、その種類の定義が annotations.anchors で答える id（レコードそれ自身の id か、レコードの中の物の id）だけで、スパンには結び付かない。
// レコードが変わって答える id が無くなると、その id を結び付く物から外し、結び付く物が全部無くなったアノテーションは残らない（同じ書き込みで外し、Undo で戻さない）
import { type Anchor, type Annotation, anchorsOf, isIdAnchor, NO_ANCHORS, shapeFits } from "./annotation"
import type { CoreCatalog } from "./core-catalog"
import { REMOVED, type RecordChange } from "./records"

// 種類ごとのレコードのアノテーション（種類の id → レコードの id → 並び。1 つも無いレコードは持たなくてよい）
export type RecordAnnotations = Readonly<Record<string, Readonly<Record<string, readonly Annotation[]>>>>

// レコード 1 件のアノテーションの並びの置き換え（空の並びなら消す）
export interface RecordAnnotationsChange {
  subject: string
  id: string
  annotations: readonly Annotation[]
}

// レコードのアノテーションの読み口: 種類 subject の id のレコードの並び（無ければ空）
export type RecordAnnotationsOf = (subject: string, id: string) => readonly Annotation[]

// 並び all を読む読み口
export const recordAnnotationsIn =
  (all: RecordAnnotations): RecordAnnotationsOf =>
  (subject, id) =>
    all[subject]?.[id] ?? []

// 種類 subject のレコード record に結び付けられる物の id（種類がアノテーションを受けなければ空。消えたレコードも空）
function recordAnchorIds(catalog: CoreCatalog, subject: string, record: unknown): ReadonlySet<string> {
  const def = catalog.subjects.get(subject)?.annotations
  return def && record !== REMOVED ? new Set(def.anchors(record as never)) : new Set()
}

// 種類 subject のレコードで、種類 annotation のアノテーションを使えるか（対象の定義が受け、外していない）
export const recordAnnotationAllowed = (catalog: CoreCatalog, subject: string, annotation: string): boolean => {
  const def = catalog.subjects.get(subject)?.annotations
  return def !== undefined && !(def.without?.includes(annotation) ?? false)
}

// アクションが返した、種類 subject のレコード record の並び after が決まりを守っているか: id が重ならず、前の並び before から足した・変えた物はどれも、
// 形に合い、そのレコードで使える種類で、結び付く物がどれもレコードの答える id（スパンは使えない）。前からあって変えていない物は見ない
export function recordAnnotationsSettle(
  catalog: CoreCatalog,
  subject: string,
  record: unknown,
  before: readonly Annotation[],
  after: readonly Annotation[],
): boolean {
  if (new Set(after.map(a => a.id)).size !== after.length) return false
  const kept = new Set(before)
  const ids = recordAnchorIds(catalog, subject, record)
  return after.every(
    a =>
      kept.has(a) ||
      (shapeFits(catalog, a) &&
        recordAnnotationAllowed(catalog, subject, a.annotation) &&
        a.anchors.every(x => isIdAnchor(x) && ids.has(x))),
  )
}

// 結び付けられる物 ids に無い物を結び付く物から外し（スパンも外す）、結び付く物が全部無くなったアノテーションを消す（変わらなければ同じ並び）
export function pruneRecord(annotations: readonly Annotation[], ids: ReadonlySet<string>): readonly Annotation[] {
  if (annotations.length === 0) return annotations
  let changed = false
  const next = annotations.flatMap(a => {
    if (!Array.isArray(a.anchors)) return [a]
    const kept = a.anchors.filter((x: Anchor) => isIdAnchor(x) && ids.has(x))
    if (kept.length === a.anchors.length) return [a]
    changed = true
    const anchors = anchorsOf(kept)
    return anchors !== NO_ANCHORS ? [{ ...a, anchors }] : []
  })
  return changed ? next : annotations
}

// 変わったレコード changes（同じ書き込みの全部）で、結び付く物が無くなったアノテーションを外す、レコードごとの並びの置き換え（変わらないレコードは含めない）。
// レコードが消えたら、そのレコードの並びを全部消す
export function recordAnchorsGone(
  catalog: CoreCatalog,
  of: RecordAnnotationsOf,
  changes: readonly RecordChange[],
): readonly RecordAnnotationsChange[] {
  const last = new Map<string, RecordChange>()
  for (const c of changes) last.set(`${c.subject}\n${c.id}`, c)
  return [...last.values()].flatMap(c => {
    const now = of(c.subject, c.id)
    if (now.length === 0) return []
    const next = pruneRecord(now, recordAnchorIds(catalog, c.subject, c.record))
    return next === now ? [] : [{ subject: c.subject, id: c.id, annotations: next }]
  })
}
