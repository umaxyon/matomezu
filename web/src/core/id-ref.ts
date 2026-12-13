// id の入る所の印（idRef）: アクションの引数とページのフィールドなどの形（zod）のうち、書庫の物・レコード・アセットの id が入る所に付ける。
// AI は id を先頭 8 文字で送ってよく、常駐は印の付いた所（と許可スコープが名乗る引数）だけを完全な id に直す。印の無い所に知っている id の先頭 8 文字が来たら断る。
// 印は zod の globalRegistry の meta に置く（.describe・.min などで作り直しても付いてくる）。AI に見せる形（aiSchema）には出さない。
// 形をたどって、id を持つ物の形の所のうち id を書いていない物も探す（idlessPaths。中身に id を振るのに使う）
import { z } from "zod"

// 印の meta の名前
export const ID_REF = "idRef"

// 形 schema に、id の入る所の印を付けた物
export function idRef<T extends z.ZodType>(schema: T): T {
  return schema.meta({ [ID_REF]: true }) as T
}

// 形 schema に、id の入る所の印が付いているか
const isIdRef = (schema: z.ZodType): boolean => z.globalRegistry.get(schema)?.[ID_REF] === true

type Path = readonly (string | number)[]
type Def = { type: string } & Record<string, unknown>

const defOf = (schema: z.ZodType): Def => (schema as unknown as { _zod: { def: Def } })._zod.def
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

// 値 value のうち、形 schema で印の付いた所にある文字の値の道（並びの中は番号）。形に合わない値でも辿れる所まで辿る。
// どの枝の形か決まらない union は、値に合いそうな枝の全部が同じ道に印を付けているときだけ、その道を返す
export function idRefPaths(schema: z.ZodType, value: unknown, at: Path = []): Path[] {
  return markedPaths(schema, value, s => (isIdRef(s) ? true : undefined), at).map(m => m.path)
}

// 印の付いた所: 値の中の道と、そこの印（markOf が形から読んだ物）
export interface Marked<M> {
  path: Path
  mark: M
}

// 値 value のうち、形 schema で印（markOf が形から読む。無ければ undefined）の付いた所にある文字の値の道と、その印。形に合わない値でも辿れる所まで辿る。
// どの枝の形か決まらない union は、値に合いそうな枝の全部が同じ道に同じ印を付けているときだけ、その道を返す
export function markedPaths<M>(
  schema: z.ZodType,
  value: unknown,
  markOf: (schema: z.ZodType) => M | undefined,
  at: Path = [],
): Marked<M>[] {
  const mark = markOf(schema)
  if (mark !== undefined) {
    if (typeof value === "string") return [{ path: at, mark }]
    if (Array.isArray(value))
      return value.flatMap((v, i) => (typeof v === "string" ? [{ path: [...at, i], mark }] : []))
  }
  const walk = (s: z.ZodType, v: unknown, p: Path) => markedPaths(s, v, markOf, p)
  const def = defOf(schema)
  switch (def.type) {
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "readonly":
    case "catch":
    case "nonoptional":
    case "success":
      return walk(def.innerType as z.ZodType, value, at)
    case "pipe":
      return walk(def.in as z.ZodType, value, at)
    case "lazy":
      return walk((def.getter as () => z.ZodType)(), value, at)
    case "object": {
      if (!isObject(value)) return []
      const shape = def.shape as Record<string, z.ZodType>
      const rest = def.catchall as z.ZodType | undefined
      return Object.entries(value).flatMap(([k, v]) => {
        const s = shape[k] ?? rest
        return s ? walk(s, v, [...at, k]) : []
      })
    }
    case "record": {
      if (!isObject(value)) return []
      return Object.entries(value).flatMap(([k, v]) => walk(def.valueType as z.ZodType, v, [...at, k]))
    }
    case "array":
      return Array.isArray(value) ? value.flatMap((v, i) => walk(def.element as z.ZodType, v, [...at, i])) : []
    case "tuple": {
      if (!Array.isArray(value)) return []
      const items = def.items as z.ZodType[]
      return value.flatMap((v, i) => (items[i] ? walk(items[i], v, [...at, i]) : []))
    }
    case "intersection":
      return [...walk(def.left as z.ZodType, value, at), ...walk(def.right as z.ZodType, value, at)]
    case "union":
      return unionMarks(def.options as z.ZodType[], value, markOf, at)
    default:
      return []
  }
}

// 値 value のうち、形 schema で id のフィールドを持つ物の形（object）に当たる物で、その id の値（書いていなければ undefined）が lacks に当たる物の道（並びの中は番号。前から順に）。
// 形に合わない値でも辿れる所まで辿る。形の決まらない所（record・unknown など）の中は辿らない。union は値に合いそうな最初の枝で、intersection は左の形で辿る
export function idlessPaths(
  schema: z.ZodType,
  value: unknown,
  lacks: (id: unknown) => boolean = id => id === undefined,
  at: Path = [],
): Path[] {
  const walk = (s: z.ZodType, v: unknown, p: Path) => idlessPaths(s, v, lacks, p)
  const def = defOf(schema)
  switch (def.type) {
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "readonly":
    case "catch":
    case "nonoptional":
    case "success":
      return walk(def.innerType as z.ZodType, value, at)
    case "pipe":
      return walk(def.in as z.ZodType, value, at)
    case "lazy":
      return walk((def.getter as () => z.ZodType)(), value, at)
    case "object": {
      if (!isObject(value)) return []
      const shape = def.shape as Record<string, z.ZodType>
      const own = "id" in shape && lacks(value.id) ? [at] : []
      return [...own, ...Object.entries(value).flatMap(([k, v]) => (shape[k] ? walk(shape[k], v, [...at, k]) : []))]
    }
    case "array":
      return Array.isArray(value) ? value.flatMap((v, i) => walk(def.element as z.ZodType, v, [...at, i])) : []
    case "tuple": {
      if (!Array.isArray(value)) return []
      const items = def.items as z.ZodType[]
      return value.flatMap((v, i) => (items[i] ? walk(items[i], v, [...at, i]) : []))
    }
    case "intersection":
      return walk(def.left as z.ZodType, value, at)
    case "union": {
      const fit = (def.options as z.ZodType[]).find(o => fitsLoosely(o, value))
      return fit ? walk(fit, value, at) : []
    }
    default:
      return []
  }
}

// union の枝のうち値に合いそうな物の全部が付けている道と印（合いそうな枝が無ければ無い）
function unionMarks<M>(
  options: readonly z.ZodType[],
  value: unknown,
  markOf: (schema: z.ZodType) => M | undefined,
  at: Path,
): Marked<M>[] {
  const fits = options.filter(o => fitsLoosely(o, value))
  if (fits.length === 0) return []
  const [first, ...others] = fits.map(o => markedPaths(o, value, markOf, at).map(m => JSON.stringify(m)))
  const common = (first ?? []).filter(m => others.every(o => o.includes(m)))
  return common.map(m => JSON.parse(m) as Marked<M>)
}

// 値 value が形 schema の枝に合いそうか: 値の種類（文字・並び・物）が合い、物なら値のキーが全部その形にあり、決まった値（literal）のキーが合う
function fitsLoosely(schema: z.ZodType, value: unknown): boolean {
  const def = defOf(schema)
  switch (def.type) {
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "readonly":
    case "catch":
    case "nonoptional":
      return value === undefined || value === null || fitsLoosely(def.innerType as z.ZodType, value)
    case "pipe":
      return fitsLoosely(def.in as z.ZodType, value)
    case "lazy":
      return fitsLoosely((def.getter as () => z.ZodType)(), value)
    case "string":
    case "enum":
      return typeof value === "string"
    case "literal":
      return (def.values as unknown[]).includes(value)
    case "array":
    case "tuple":
      return Array.isArray(value)
    case "record":
      return isObject(value)
    case "union":
      return (def.options as z.ZodType[]).some(o => fitsLoosely(o, value))
    case "object": {
      if (!isObject(value)) return false
      const shape = def.shape as Record<string, z.ZodType>
      return Object.entries(value).every(([k, v]) => {
        const s = shape[k]
        if (!s) return def.catchall !== undefined && defOf(def.catchall as z.ZodType).type !== "never"
        return defOf(s).type !== "literal" || fitsLoosely(s, v)
      })
    }
    default:
      return true
  }
}
