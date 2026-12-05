// id の入る所の印（idRef）: アクションの引数とページのフィールドなどの形（zod）のうち、書庫の物・レコード・アセットの id が入る所に付ける。
// AI は id を先頭 8 文字で送ってよく、常駐は印の付いた所（と許可スコープが名乗る引数）だけを完全な id に直す。印の無い所に知っている id の先頭 8 文字が来たら断る。
// 印は zod の globalRegistry の meta に置く（.describe・.min などで作り直しても付いてくる）。AI に見せる形（aiSchema）には出さない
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
  if (isIdRef(schema)) {
    if (typeof value === "string") return [at]
    if (Array.isArray(value)) return value.flatMap((v, i) => (typeof v === "string" ? [[...at, i]] : []))
  }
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
      return idRefPaths(def.innerType as z.ZodType, value, at)
    case "pipe":
      return idRefPaths(def.in as z.ZodType, value, at)
    case "lazy":
      return idRefPaths((def.getter as () => z.ZodType)(), value, at)
    case "object": {
      if (!isObject(value)) return []
      const shape = def.shape as Record<string, z.ZodType>
      const rest = def.catchall as z.ZodType | undefined
      return Object.entries(value).flatMap(([k, v]) => {
        const s = shape[k] ?? rest
        return s ? idRefPaths(s, v, [...at, k]) : []
      })
    }
    case "record": {
      if (!isObject(value)) return []
      return Object.entries(value).flatMap(([k, v]) => idRefPaths(def.valueType as z.ZodType, v, [...at, k]))
    }
    case "array":
      return Array.isArray(value) ? value.flatMap((v, i) => idRefPaths(def.element as z.ZodType, v, [...at, i])) : []
    case "tuple": {
      if (!Array.isArray(value)) return []
      const items = def.items as z.ZodType[]
      return value.flatMap((v, i) => (items[i] ? idRefPaths(items[i], v, [...at, i]) : []))
    }
    case "intersection":
      return [...idRefPaths(def.left as z.ZodType, value, at), ...idRefPaths(def.right as z.ZodType, value, at)]
    case "union":
      return unionPaths(def.options as z.ZodType[], value, at)
    default:
      return []
  }
}

// union の枝のうち値に合いそうな物の全部が付けている道（合いそうな枝が無ければ無い）
function unionPaths(options: readonly z.ZodType[], value: unknown, at: Path): Path[] {
  const fits = options.filter(o => fitsLoosely(o, value))
  if (fits.length === 0) return []
  const [first, ...others] = fits.map(o => idRefPaths(o, value, at).map(p => JSON.stringify(p)))
  const common = (first ?? []).filter(p => others.every(o => o.includes(p)))
  return common.map(p => JSON.parse(p) as Path)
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
