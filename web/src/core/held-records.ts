// 窓が中身を持っていないレコードの行: 対象の定義が名乗った後読みフィールド（heldLater）を抜き、印 @unheld を付けた物。
// 常駐が窓に渡し、窓は要るときに全部のレコードを常駐から受け取る。ホストのエンジンと保存する所には、この行は無い
import { z } from "zod"
import type { CoreCatalog } from "./core-catalog"
import type { HeldLater, SubjectDef } from "./def/subject"
import type { RecordSource } from "./record-source"

// 持っていないレコードの行に付く印のフィールドの名前（レコードの形は、この名前のフィールドを持てない。E171）
export const UNHELD = "@unheld"

// レコードの形 record と、後読みフィールドの宣言（書かない種類もある）
export type RecordKind = { readonly record: z.ZodType; readonly heldLater?: HeldLater }

// 種類 K の、窓に在るレコードの型（後読みフィールドは、持っていないことがあるので無い）
export type RowOfKind<K extends { readonly record: z.ZodType }> = K extends {
  readonly heldLater: { readonly fields: readonly (infer F extends string)[] }
}
  ? Omit<z.output<K["record"]>, F>
  : z.output<K["record"]>

// 値 value が、中身を持っていないレコードの行か（種類が自分のフィールドに付けない名前の印なので、種類を見ずに決める）
export const isUnheldRecord = (
  value: unknown,
): value is Readonly<Record<string, unknown>> & { readonly [UNHELD]: true } =>
  typeof value === "object" && value !== null && (value as { [UNHELD]?: unknown })[UNHELD] === true

// レコード record の、中身を持っていない行（抜くフィールドが無ければ record のまま）。常駐の Go も同じ決め方で抜く（internal/server）
export function unheldRecordOf(later: HeldLater | undefined, record: Readonly<Record<string, unknown>>): unknown {
  if (later === undefined || (later.onlyWith !== undefined && record[later.onlyWith] === undefined)) return record
  if (!later.fields.some(f => record[f] !== undefined)) return record
  const left = Object.entries(record).filter(([k]) => !later.fields.includes(k))
  return { ...Object.fromEntries(left), [UNHELD]: true }
}

// 後読みフィールドを抜いた行の形（作れなければ undefined: 形の全体の確かめ〈refine〉を持つか、無いフィールドを名乗っている）
const rowShapes = new WeakMap<z.ZodType, z.ZodType | undefined>()
function unheldShapeOf(kind: RecordKind): z.ZodType | undefined {
  if (kind.heldLater === undefined) return undefined
  if (rowShapes.has(kind.record)) return rowShapes.get(kind.record)
  const shape = madeShape(kind)
  rowShapes.set(kind.record, shape)
  return shape
}
function madeShape({ record, heldLater }: RecordKind): z.ZodType | undefined {
  if (heldLater === undefined || !(record instanceof z.ZodObject)) return undefined
  try {
    return record
      .omit(Object.fromEntries(heldLater.fields.map(f => [f, true])) as never)
      .extend({ [UNHELD]: z.literal(true) })
  } catch {
    return undefined
  }
}

// 値 value が、種類 kind のレコードの形に合うか（中身を持っていない行は、後読みフィールドを抜いた形で確かめる）
export function fitsRecord(kind: RecordKind, value: unknown): boolean {
  const raw = rawRecord(value)
  const shape = isUnheldRecord(raw) ? unheldShapeOf(kind) : kind.record
  return shape?.safeParse(raw).success === true
}

// 対象の定義 def の、後読みフィールドの宣言の誤り（無ければ空）: 台帳アセンブルが E171 の {why} に書く
export function heldLaterProblems(def: Pick<SubjectDef, "record" | "heldLater">): string[] {
  const later = def.heldLater
  if (later === undefined) return []
  const shape = def.record.shape
  const problems: string[] = []
  if (later.fields.length === 0) problems.push("names no field")
  for (const f of later.fields)
    if (!(f in shape)) problems.push(`names ${f}, which is not a field of the record`)
    else if (f === "id") problems.push("names id, which every record is found by")
  if (UNHELD in shape) problems.push(`needs a record without a field named ${UNHELD}`)
  const by = later.onlyWith
  if (by !== undefined) {
    if (!(by in shape)) problems.push(`has onlyWith ${by}, which is not a field of the record`)
    else if (later.fields.includes(by)) problems.push(`has onlyWith ${by}, which is one of its own fields`)
    else if (!def.record.shape[by]?.safeParse(undefined).success)
      problems.push(`has onlyWith ${by}, which every record has`)
  }
  if (problems.length === 0 && unheldShapeOf(def) === undefined)
    problems.push("needs a record without a check over the whole record (refine)")
  return problems
}

// レコード 1 件の在り処（種類と id）
export type RecordAt = { readonly subject: string; readonly id: string }

// 足りないレコードを読んだ印（アクションを止めるために投げる。performIn が受ける）
class NeedsRecord extends Error {}

// 読むと止まる行 → 元の行（形は元の行で確かめる）
const rawOf = new WeakMap<object, object>()
const rawRecord = (value: unknown): unknown =>
  typeof value === "object" && value !== null ? (rawOf.get(value) ?? value) : value

// 読み口 source の、中身を持っていない行を、後読みフィールドを読むと lacks に知らせて止まる行に替えた読み口。
// 途中で受け止める所があっても分かるように、投げるだけでなく lacks にも知らせる。同じ行には、いつも同じ行を返す
export function stoppingSource(
  catalog: CoreCatalog,
  source: RecordSource,
  lacks: (record: RecordAt) => void,
): RecordSource {
  const made = new Map<object, object>()
  const stopping = (subject: string, id: string, row: unknown): unknown => {
    if (!isUnheldRecord(row)) return row
    const before = made.get(row)
    if (before) return before
    const out: Record<string, unknown> = { ...row }
    for (const f of catalog.subjects.get(subject)?.heldLater?.fields ?? [])
      Object.defineProperty(out, f, {
        enumerable: true,
        get: () => {
          lacks({ subject, id })
          throw new NeedsRecord(`${subject} ${id}: ${f} is not held`)
        },
      })
    made.set(row, out)
    rawOf.set(out, row)
    return out
  }
  return {
    ...source,
    byId: (subject, id) => stopping(subject, id, source.byId(subject, id)),
    candidates: (subject, where) => {
      const rows = source.candidates(subject, where)
      if (catalog.subjects.get(subject)?.heldLater === undefined) return rows
      return Object.fromEntries(Object.entries(rows).map(([id, r]) => [id, stopping(subject, id, r)]))
    },
  }
}
