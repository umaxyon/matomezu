// 送り先のワークルームに結び付くアノテーション（種類の定義の recipient）: 消えたワークルームを送り先に持つアノテーションを、どのページからも消す。
// アクションの書き込み（core/perform-world-gone.ts）と、種類が機能台帳に戻ったときに消す書き込み（core の読む関数が決めて常駐が書く）で同じ決まりを使う
import type { Annotation, Annotations } from "../annotation"
import type { CoreCatalog } from "../core-catalog"
import { REMOVED, type RecordChange } from "../records"

// ワークルームの種類（役 workrooms）の id
const workroomSubjects = (catalog: CoreCatalog): string[] =>
  [...catalog.subjects.values()].flatMap(s => (s.role === "workrooms" ? [s.id] : []))

// レコードの変わり records のうち、消えたワークルーム（役 workrooms の種類のレコード）の id
export function workroomsGone(catalog: CoreCatalog, records: readonly RecordChange[]): ReadonlySet<string> {
  const rooms = new Set(workroomSubjects(catalog))
  return new Set(records.flatMap(c => (rooms.has(c.subject) && c.record === REMOVED ? [c.id] : [])))
}

// アノテーション a の送り先のワークルームの id（種類が送り先を答えない・形が合わないなら undefined）
export function recipientOf(catalog: CoreCatalog, a: Annotation): string | undefined {
  const def = catalog.annotations.get(a.annotation)
  if (def?.recipient === undefined) return undefined
  const parsed = def.props.safeParse(a.props)
  if (!parsed.success) return undefined
  return def.recipient(parsed.data)
}

// ページごとのアノテーション all から、送り先が gone に当たる物を除いた並び（除いた物のあるページだけ。全部除いたページは空の並び）
export function workroomRemovals(
  catalog: CoreCatalog,
  all: Annotations,
  gone: (workroom: string) => boolean,
): Annotations {
  const out: Record<string, readonly Annotation[]> = {}
  for (const [page, list] of Object.entries(all)) {
    const kept = list.filter(a => {
      const room = recipientOf(catalog, a)
      return room === undefined || !gone(room)
    })
    if (kept.length !== list.length) out[page] = kept
  }
  return out
}

// 変わったページの並び changed のうち、送り先を持ち、前の並び before に無かった（足した）・送り先が変わった・AI の応えを新しく待つようになった（送り直した）物
// （keepsRecipient の確かめ RecipientCheck に渡す物）
export function sentAnnotations(
  catalog: CoreCatalog,
  before: Annotations,
  changed: Annotations,
): { page: string; workroom: string; annotation: Annotation }[] {
  return Object.entries(changed).flatMap(([page, list]) =>
    list.flatMap(a => {
      const workroom = recipientOf(catalog, a)
      if (workroom === undefined) return []
      const was = before[page]?.find(b => b.id === a.id && b.annotation === a.annotation)
      const same =
        was !== undefined && recipientOf(catalog, was) === workroom && (awaits(catalog, was) || !awaits(catalog, a))
      return same ? [] : [{ page, workroom, annotation: a }]
    }),
  )
}

// 待たなくなったアノテーション 1 つ（付いているページ・待っていた送り先・前と後）
interface Ended {
  page: string
  workroom: string
  before: Annotation
  after: Annotation | "removed"
}

// 変わったページの並び changed のうち、前の並び before で送り先の AI の応えを待っていて、待たなくなった物（読んだ・送り先を変えた。消えたなら after は removed）。
// sentAnnotations の裏返し（待たなくなったアノテーションを見るフォローステップに渡す物）
export function awaitingEnded(catalog: CoreCatalog, before: Annotations, changed: Annotations): Ended[] {
  return Object.entries(changed).flatMap(([page, list]) =>
    (before[page] ?? []).flatMap((was): Ended[] => {
      const workroom = recipientOf(catalog, was)
      if (workroom === undefined || !awaits(catalog, was)) return []
      const now = list.find(a => a.id === was.id && a.annotation === was.annotation)
      if (now === undefined) return [{ page, workroom, before: was, after: "removed" }]
      return awaits(catalog, now) && recipientOf(catalog, now) === workroom
        ? []
        : [{ page, workroom, before: was, after: now }]
    }),
  )
}

// 送り先の AI の応えを新しく待つようになったアノテーション（送り先のワークルームの id と、付いているページか、付いているレコードか、付いているブックかブックの外のバインダ（後の 2 つはページが空））
export interface Awaited {
  workroom: string
  page: string
  record?: { subject: string; id: string }
  book?: string
  annotation: Annotation
}

// 変わったページの並び changed のうち、送り先を持ち、AI の応えを待っていて（種類の awaits）、前の並び before では待っていなかった物（新しく付けた・再送した物）
export function newlyAwaiting(catalog: CoreCatalog, before: Annotations, changed: Annotations): Awaited[] {
  return Object.entries(changed).flatMap(([page, list]) =>
    newlyAwaitingIn(catalog, before[page], list).map(({ workroom, annotation }) => ({ workroom, page, annotation })),
  )
}

// 変わったレコードの並び changed（前の並びは before で引く）のうち、newlyAwaiting と同じ物
export function newlyAwaitingOnRecords(
  catalog: CoreCatalog,
  before: (subject: string, id: string) => readonly Annotation[],
  changed: readonly { subject: string; id: string; annotations: readonly Annotation[] }[],
): Awaited[] {
  return changed.flatMap(c =>
    newlyAwaitingIn(catalog, before(c.subject, c.id), c.annotations).map(({ workroom, annotation }) => ({
      workroom,
      page: "",
      record: { subject: c.subject, id: c.id },
      annotation,
    })),
  )
}

// アノテーション a が AI の応えを待っているか（種類の awaits）
function awaits(catalog: CoreCatalog, a: Annotation): boolean {
  const def = catalog.annotations.get(a.annotation)
  const parsed = def?.awaits ? def.props.safeParse(a.props) : undefined
  return parsed?.success === true && def?.awaits?.(parsed.data) === true
}

// 1 つの並び list のうち、送り先を持ち、AI の応えを待っていて、前の並び before では待っていなかった物
function newlyAwaitingIn(
  catalog: CoreCatalog,
  before: readonly Annotation[] | undefined,
  list: readonly Annotation[],
): { workroom: string; annotation: Annotation }[] {
  return list.flatMap(a => {
    const workroom = recipientOf(catalog, a)
    if (workroom === undefined || !awaits(catalog, a)) return []
    const was = before?.find(b => b.id === a.id && b.annotation === a.annotation)
    return was !== undefined && awaits(catalog, was) && recipientOf(catalog, was) === workroom
      ? []
      : [{ workroom, annotation: a }]
  })
}
