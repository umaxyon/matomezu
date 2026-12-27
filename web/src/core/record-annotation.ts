// レコードのアノテーション: 対象の定義が足した種類のレコードに結び付くアノテーション（形は core/annotation.ts の Annotation と同じ）。種類と id の組ごとに並びで持つ。
// 結び付く物は、その種類の定義が annotations.anchors で答える id（レコードそれ自身の id か、レコードの中の物の id）と、annotations.ranges を書いた種類なら鳥レンジで、スパンには結び付かない。
// レコードが変わって答える id が無くなると、その id を結び付く物から外し、結び付く物が全部無くなったアノテーションは残らない（同じ書き込みで外し、Undo で戻さない）。
// 鳥レンジはレコードが消えたときだけ外す
import {
  type Anchor,
  type Annotation,
  anchorsOf,
  BRIEF_LIMIT,
  isIdAnchor,
  isRangeAnchor,
  NO_ANCHORS,
  restoreAnnotations,
  shapeFits,
} from "./annotation"
import { briefLine } from "./brief"
import type { CoreCatalog } from "./core-catalog"
import { recipientOf } from "./mediator"
import { REMOVED, type RecordChange, recordKeyOf } from "./records"

// 種類ごとのレコードのアノテーション（種類の id → レコードの id → 並び。1 つも無いレコードは持たなくてよい）
export type RecordAnnotationTable = Readonly<Record<string, Readonly<Record<string, readonly Annotation[]>>>>

// レコード 1 件のアノテーションの並びの置き換え（空の並びなら消す）
export interface RecordAnnotationsChange {
  subject: string
  id: string
  annotations: readonly Annotation[]
}

// レコードのアノテーションの読み口: 種類 subject の id のレコードの並び（無ければ空）
export type RecordAnnotationsOf = (subject: string, id: string) => readonly Annotation[]

// アノテーションを付けるレコード（種類の id と、レコードの id）
export interface AnnotatedRecord {
  subject: string
  id: string
}

// レコードのアノテーションが対象のアクションの宛先（perform の on の、種類 subject のレコード record）
export interface RecordOn {
  subject: string
  record: string
}

// 並び all を読む読み口
export const recordAnnotationsIn =
  (all: RecordAnnotationTable): RecordAnnotationsOf =>
  (subject, id) =>
    all[subject]?.[id] ?? []

// 並び all に、変わったレコードの並び changed を入れた物（空の並びのレコードは持たない。変わりが無ければ all のまま）
export function withRecordAnnotations(
  all: RecordAnnotationTable,
  changed: readonly RecordAnnotationsChange[] | undefined,
): RecordAnnotationTable {
  if (!changed || changed.length === 0) return all
  const next: Record<string, Record<string, readonly Annotation[]>> = { ...all }
  for (const c of changed) {
    const { [c.id]: _, ...rest } = next[c.subject] ?? {}
    const of = c.annotations.length > 0 ? { ...rest, [c.id]: c.annotations } : rest
    if (Object.keys(of).length > 0) next[c.subject] = of
    else delete next[c.subject]
  }
  return next
}

// 外から来たレコードごとの並び（[{subject, id, annotations}]）。形の合わない物は外す
export const restoreRecordAnnotationsChanges = (saved: unknown): RecordAnnotationsChange[] =>
  Array.isArray(saved)
    ? saved.flatMap(c =>
        typeof c?.subject === "string" && typeof c?.id === "string"
          ? [{ subject: c.subject, id: c.id, annotations: restoreAnnotations(c.annotations) }]
          : [],
      )
    : []

// 並び all の全部を、レコードごとの並びにした物（アノテーションの有るレコードだけ）
export const recordAnnotationsList = (all: RecordAnnotationTable): RecordAnnotationsChange[] =>
  Object.entries(all).flatMap(([subject, byId]) =>
    Object.entries(byId).flatMap(([id, annotations]) => (annotations.length > 0 ? [{ subject, id, annotations }] : [])),
  )

// 種類 subject のレコード record に、結び付く物を結び付けられるかの問い（答える id か、種類が受ければ鳥レンジ。種類がアノテーションを受けなければ、
// 消えたレコードも、何も結び付けられない）
function recordAnchorFits(catalog: CoreCatalog, subject: string, record: unknown): (anchor: Anchor) => boolean {
  const def = catalog.subjects.get(subject)?.annotations
  if (!def || record === REMOVED) return () => false
  const ids = new Set(def.anchors(record as never))
  return x => (isIdAnchor(x) ? ids.has(x) : def.ranges === true && isRangeAnchor(x))
}

// 種類 subject のレコードで、種類 annotation のアノテーションを使えるか（対象の定義が受け、外していない）
export const recordAnnotationAllowed = (catalog: CoreCatalog, subject: string, annotation: string): boolean => {
  const def = catalog.subjects.get(subject)?.annotations
  return def !== undefined && !(def.without?.includes(annotation) ?? false)
}

// アクションが返した、種類 subject のレコード record の並び after が決まりを守っているか: id が重ならず、前の並び before から足した・変えた物はどれも、
// 形に合い、そのレコードで使える種類で、結び付く物がどれもレコードの答える id か、種類が受ければ鳥レンジ（スパンは使えない）。前からあって変えていない物は見ない
export function recordAnnotationsSettle(
  catalog: CoreCatalog,
  subject: string,
  record: unknown,
  before: readonly Annotation[],
  after: readonly Annotation[],
): boolean {
  if (new Set(after.map(a => a.id)).size !== after.length) return false
  const kept = new Set(before)
  const fitsAnchor = recordAnchorFits(catalog, subject, record)
  return after.every(a => kept.has(a) || recordFits(catalog, subject, fitsAnchor, a))
}

// 1 つのアノテーションが、種類 subject のレコード（fitsAnchor はそのレコードに結び付けられるかの問い）で決まりを守っているか
const recordFits = (
  catalog: CoreCatalog,
  subject: string,
  fitsAnchor: (anchor: Anchor) => boolean,
  a: Annotation,
): boolean =>
  shapeFits(catalog, a) && recordAnnotationAllowed(catalog, subject, a.annotation) && a.anchors.every(fitsAnchor)

// AI に見せる、レコード 1 件のアノテーション: 付いているレコード（種類と id）と、AI の応えを待っているか（種類の awaits）と、送り先のワークルームの id（種類の recipient）を添えた並びと、
// 待っている物を知らせる 1 行（種類の aiBrief。アノテーションの id → 1 行。答えない種類・決まりを守らない物は無い）
export function recordAnnotationsForAi(
  catalog: CoreCatalog,
  at: { subject: string; id: string },
  record: unknown,
  annotations: readonly Annotation[],
): HeldForAi {
  const fitsAnchor = recordAnchorFits(catalog, at.subject, record)
  return heldForAi(catalog, annotations, a => recordFits(catalog, at.subject, fitsAnchor, a), { record: at })
}

// AI に見せる、レコードかブックが持つアノテーションの並びと、待っている物を知らせる 1 行（アノテーションの id → 1 行）
export interface HeldForAi {
  annotations: unknown[]
  briefs: Record<string, string>
}

// 持ち主の 1 つ（レコードかブック）のアノテーション annotations を AI に見せる形: 付いている所 at と、AI の応えを待っているか（種類の awaits）と、
// 送り先のワークルームの id（種類の recipient）を添えた並びと、待っている物を知らせる 1 行（種類の aiBrief）。fits が偽の物（決まりを守らない物）は待たず、1 行も無い
export function heldForAi(
  catalog: CoreCatalog,
  annotations: readonly Annotation[],
  fits: (a: Annotation) => boolean,
  at: Readonly<Record<string, unknown>>,
): HeldForAi {
  const briefs: Record<string, string> = {}
  const list = annotations.map(a => {
    const def = catalog.annotations.get(a.annotation)
    const fit = fits(a)
    const awaits = def?.awaits !== undefined && fit && def.awaits(a.props)
    const workroom = fit ? recipientOf(catalog, a) : undefined
    const line = fit && def?.aiBrief ? briefLine(def.aiBrief(a.props), BRIEF_LIMIT) : ""
    if (line !== "") briefs[a.id] = line
    return { ...a, ...at, awaits, ...(workroom !== undefined ? { workroom } : {}) }
  })
  return { annotations: list, briefs }
}

// 結び付けられない物（fitsAnchor が答えない物。スパンも）を結び付く物から外し、結び付く物が全部無くなったアノテーションを消す（変わらなければ同じ並び）
export function pruneRecord(
  annotations: readonly Annotation[],
  fitsAnchor: (anchor: Anchor) => boolean,
): readonly Annotation[] {
  if (annotations.length === 0) return annotations
  let changed = false
  const next = annotations.flatMap(a => {
    if (!Array.isArray(a.anchors)) return [a]
    const kept = a.anchors.filter(fitsAnchor)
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
  for (const c of changes) last.set(recordKeyOf(c), c)
  return [...last.values()].flatMap(c => {
    const now = of(c.subject, c.id)
    if (now.length === 0) return []
    const next = pruneRecord(now, recordAnchorFits(catalog, c.subject, c.record))
    return next === now ? [] : [{ subject: c.subject, id: c.id, annotations: next }]
  })
}
