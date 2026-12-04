// 送り先のワークルームに結び付くアノテーション（種類の定義の recipient）: 消えたワークルームを送り先に持つアノテーションを、どのページからも消す。
// アクションの書き込み（core/perform-world.ts）と、種類が機能台帳に戻ったときに消す書き込み（core の読む関数が決めて常駐が書く）で同じ決まりを使う
import type { Annotation, Annotations } from "../annotation"
import type { CoreCatalog } from "../core-catalog"
import type { RecordSource } from "../record-source"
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

// 変わったページの並び changed のうち、送り先のワークルームが読み口 source に無い物の id（前の並び before に同じ id・同じ送り先で在った物は見ない）
export function strayRecipients(
  catalog: CoreCatalog,
  source: RecordSource,
  before: Annotations,
  changed: Annotations,
): string[] {
  const rooms = workroomSubjects(catalog)
  const there = (room: string) => rooms.some(s => source.byId(s, room) !== undefined)
  return Object.entries(changed).flatMap(([page, list]) =>
    list.flatMap(a => {
      const room = recipientOf(catalog, a)
      if (room === undefined) return []
      const was = before[page]?.find(b => b.id === a.id && b.annotation === a.annotation)
      if (was !== undefined && recipientOf(catalog, was) === room) return []
      return there(room) ? [] : [a.id]
    }),
  )
}

// 送り先の AI の応えを新しく待つようになったアノテーション（送り先のワークルームの id と、付いているページか、付いているレコード（ページは空））
export interface Awaited {
  workroom: string
  page: string
  record?: { subject: string; id: string }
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

// 1 つの並び list のうち、送り先を持ち、AI の応えを待っていて、前の並び before では待っていなかった物
function newlyAwaitingIn(
  catalog: CoreCatalog,
  before: readonly Annotation[] | undefined,
  list: readonly Annotation[],
): { workroom: string; annotation: Annotation }[] {
  const waits = (a: Annotation) => {
    const def = catalog.annotations.get(a.annotation)
    const parsed = def?.awaits ? def.props.safeParse(a.props) : undefined
    return parsed?.success === true && def?.awaits?.(parsed.data) === true
  }
  return list.flatMap(a => {
    const workroom = recipientOf(catalog, a)
    if (workroom === undefined || !waits(a)) return []
    const was = before?.find(b => b.id === a.id && b.annotation === a.annotation)
    return was !== undefined && waits(was) && recipientOf(catalog, was) === workroom
      ? []
      : [{ workroom, annotation: a }]
  })
}
