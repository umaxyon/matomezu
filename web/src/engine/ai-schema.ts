// AI に見せる形（zod の形を書き出した JSON Schema）と、引数が形に合わないときの AI への文

import { z } from "zod"
import type { CoreCatalog } from "../core/core-catalog"
import { ENUM_REF, enumValuesText } from "../core/enum-ref"
import { ID_REF } from "../core/id-ref"

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }

const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v)

// zod の形 schema を、AI に見せる JSON Schema にする: $schema の行は外し、印（core/id-ref.ts・core/enum-ref.ts）を AI に見せる形にし、
// 何度も出る部分は、そのほうが短くなるなら $defs に 1 回だけ書いて $ref で指す
export function aiSchema(schema: z.ZodType, catalog: Pick<CoreCatalog, "enumValues" | "enums">): Obj {
  const known = shownSchemas.get(schema)
  // 列挙の印があれば、今の機能台帳の値で書いた文が前と同じときだけ使い回す
  if (known?.enums.every(([mark, text]) => enumValuesText(catalog, mark) === text)) return known.shown
  const { $schema: _, ...out } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Obj
  const enums = [...enumMarks(out)].map(mark => [mark, enumValuesText(catalog, mark)] as const)
  const shown = shared(shownMarks(out, catalog) as Obj)
  shownSchemas.set(schema, { shown, enums })
  return shown
}

// 前に書き出した物（zod の形 → AI に見せる形と、その中の列挙の印ごとの文）。プラグインを足して組み直しても、ビルトインプラグインの定義の形は同じ物なので、書き出し直さない。
// shown はいくつもの組が使い回すので、受け取った側で書き換えない
const shownSchemas = new WeakMap<z.ZodType, { shown: Obj; enums: readonly (readonly [string, string])[] }>()

// v の中の列挙の印（列挙の id）
function enumMarks(v: Json, found = new Set<string>()): Set<string> {
  if (Array.isArray(v)) for (const x of v) enumMarks(x, found)
  else if (isObj(v)) {
    const mark = v[ENUM_REF]
    if (typeof mark === "string") found.add(mark)
    for (const x of Object.values(v)) enumMarks(x, found)
  }
  return found
}

// 印（meta なので JSON Schema に出る）を AI に見せる形にした物: id の入る所の印は外し（AI に見せる形は、その印の有る無しで変えない）、
// 列挙の印は外して、説明に機能台帳の値の id と aiDescription を並べる
function shownMarks(v: Json, catalog: Pick<CoreCatalog, "enumValues" | "enums">): Json {
  if (Array.isArray(v)) return v.map(x => shownMarks(x, catalog))
  if (!isObj(v)) return v
  const out = Object.fromEntries(
    Object.entries(v)
      .filter(([k, x]) => !(k === ID_REF && x === true) && k !== ENUM_REF)
      .map(([k, x]) => [k, shownMarks(x, catalog)]),
  )
  const mark = v[ENUM_REF]
  if (typeof mark !== "string") return out
  const values = enumValuesText(catalog, mark)
  return { ...out, description: typeof out.description === "string" ? `${out.description}\n${values}` : values }
}

// 同じ部分（大きい物から）を $defs に移す。名前は、その部分が出るプロパティの名前（id ならその名前の部分）から付ける
function shared(root: Obj): Obj {
  let at = root
  for (let best = mostRepeated(at); best; best = mostRepeated(at)) {
    const { text, name } = best
    const old = isObj(at.$defs) ? at.$defs : {}
    const def = freeName(name, old)
    const ref = { $ref: `#/$defs/${def}` }
    const defs = Object.fromEntries(Object.entries(old).map(([k, x]) => [k, replaced(x, text, ref)]))
    at = { ...(replaced(withoutDefs(at), text, ref) as Obj), $defs: { ...defs, [def]: JSON.parse(text) as Json } }
  }
  return at
}

const withoutDefs = ({ $defs: _, ...rest }: Obj): Obj => rest

// count 回出る部分 text を $defs に 1 回だけ書き、名前 name の $ref で指したときに減る字数（増えるなら 0 以下）
const savedBy = (text: string, count: number, name: string): number =>
  count * text.length - (text.length + name.length + 3) - count * `{"$ref":"#/$defs/${name}"}`.length

// まとめて一番減る部分（$defs の中も数える。一番上は数えない）
function mostRepeated(root: Obj): { text: string; name: string } | null {
  const seen = new Map<string, { count: number; name: string }>()
  // name は、その部分が出るプロパティ（か $defs）の名前。ほかのキーワードの下では親の名前を引き継ぐ
  const walk = (v: Json, name: string, top: boolean) => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x, name, false)
      return
    }
    if (!isObj(v)) return
    if (!top && !("$ref" in v)) {
      const text = JSON.stringify(v)
      const was = seen.get(text)
      seen.set(text, { count: (was?.count ?? 0) + 1, name: was?.name ?? name })
    }
    for (const [k, x] of Object.entries(v)) {
      if ((k === "properties" || k === "$defs") && isObj(x)) for (const [p, y] of Object.entries(x)) walk(y, p, false)
      else walk(x, name, false)
    }
  }
  walk(root, "", true)
  let best: { text: string; name: string; saved: number } | null = null
  for (const [text, { count, name }] of seen) {
    const saved = savedBy(text, count, freeName(name, {}))
    if (saved > (best?.saved ?? 0)) best = { text, name, saved }
  }
  return best
}

// 部分の名前: id（@x/y:name）なら name、ほかはそのまま。使える字だけにし、重なれば番号を付ける
function freeName(key: string, defs: Obj): string {
  const base = (key.split(":").pop() ?? "").replace(/[^A-Za-z0-9_-]/g, "") || "shared"
  let name = base
  for (let n = 2; name in defs; n++) name = `${base}-${n}`
  return name
}

function replaced(v: Json, text: string, ref: Obj): Json {
  if (Array.isArray(v)) return v.map(x => replaced(x, text, ref))
  if (!isObj(v)) return v
  if (JSON.stringify(v) === text) return ref
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, replaced(x, text, ref)]))
}

// 引数が形に合わないときの AI への文: 合わない所を 1 行ずつ（ISSUES_MAX まで）と、合わなかった一番上の引数の形（args は AI に見せる引数の JSON Schema）
const ISSUES_MAX = 5
export function badArgsText(args: Obj, issues: readonly z.core.$ZodIssue[]): string {
  const props = isObj(args.properties) ? args.properties : {}
  const lines = issues.slice(0, ISSUES_MAX).map(i => issueLine(i, Object.keys(props)))
  if (issues.length > ISSUES_MAX) lines.push(`and ${issues.length - ISSUES_MAX} more`)
  const named = [
    ...new Set(issues.flatMap(i => (typeof i.path[0] === "string" && i.path[0] in props ? [i.path[0]] : []))),
  ]
  const shapes = named.map(
    n => `the args' ${n} (JSON Schema): ${JSON.stringify(withRefs(withoutDescriptions(props[n] as Json), args))}`,
  )
  return [...lines, ...shapes].join("\n")
}

// 1 つの合わない所の行（位置は on.book・kinds[0].kind のように書く。一番上は args）
function issueLine(issue: z.core.$ZodIssue, taken: readonly string[]): string {
  const at = issue.path.reduce<string>(
    (s, p) => (typeof p === "number" ? `${s}[${p}]` : s ? `${s}.${String(p)}` : String(p)),
    "",
  )
  if (issue.code === "unrecognized_keys") {
    const it = issue.path.length === 0 ? ` (it takes ${taken.join(", ") || "none"})` : ""
    return `${at || "args"} does not take ${issue.keys.join(", ")}${it}`
  }
  return `${at || "args"}: ${issue.message}`
}

const withoutDescriptions = (v: Json): Json =>
  Array.isArray(v)
    ? v.map(withoutDescriptions)
    : isObj(v)
      ? Object.fromEntries(
          Object.entries(v).flatMap(([k, x]) => (k === "description" ? [] : [[k, withoutDescriptions(x)]])),
        )
      : v

// 部分 part に、それが（たどって）指す args の $defs を添える
function withRefs(part: Json, args: Obj): Json {
  const all = isObj(args.$defs) ? args.$defs : {}
  const used: Obj = {}
  const visit = (v: Json) => {
    if (Array.isArray(v)) v.forEach(visit)
    else if (isObj(v))
      for (const [k, x] of Object.entries(v)) {
        const name = k === "$ref" && typeof x === "string" && x.startsWith("#/$defs/") ? x.slice(8) : undefined
        if (name !== undefined && !(name in used) && name in all) {
          used[name] = withoutDescriptions(all[name] as Json)
          visit(used[name] as Json)
        } else visit(x)
      }
  }
  visit(part)
  return Object.keys(used).length > 0 && isObj(part) ? { ...part, $defs: used } : part
}
