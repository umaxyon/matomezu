// メディエーターの、台帳アセンブルの入口: プラグインが書いたまたぐ決まりの並びを集め、追加プラグインが書けない物を止め、
// core 台帳の表に入れる形にし、表どうしの食い違いを確かめる（store/plugin.ts の assemble と core-catalog.ts の buildCoreCatalog が呼ぶ）
import type { CoreCatalogParts } from "../core-catalog"
import type { AwaitingEndedFollowStepDef, EntryFollowStepDef, SentFollowStepDef } from "../def/follow-step"
import type { Versioned } from "../def/migrate"
import { type Problem, problem } from "../errors"
import { heldLaterProblems } from "../held-records"
import { splitId } from "../names"
import { type Warning, warning } from "../warnings"
import {
  type AnyFollowStepDef,
  type CatalogFollowStep,
  MEDIATED,
  MEDIATED_KEYS,
  type MediatedCatalog,
  type MediatedKey,
  type MediatedParts,
  type MediatedPluginParts,
  type PluginFollowStep,
} from "./table"

export * from "./fields"
export * from "./table"

// プラグイン plugins が書いた、またぐ決まりの並びを、core 台帳の定義の組の形に集める
export const mediatedPartsOf = (plugins: readonly (MediatedPluginParts & { id: string })[]): MediatedParts => ({
  normalizeSteps: plugins.flatMap(p => p.normalizeSteps ?? []),
  followSteps: plugins.flatMap(p => (p.followSteps ?? []).map(step => ({ plugin: p.id, step }))),
  irreversibleTypes: plugins.flatMap(p => p.irreversibleTypes ?? []),
})

// 追加プラグイン（builtin が false）が、ビルトインプラグインだけが書ける並びを書いていれば、その error の番号（無ければ null）
export function builtinOnlyBreach(
  plugin: MediatedPluginParts,
  builtin: boolean,
): (typeof MEDIATED.plugin)[MediatedKey]["builtinOnly"] {
  if (builtin) return null
  for (const key of MEDIATED_KEYS) {
    const code = MEDIATED.plugin[key].builtinOnly
    if (code !== null && plugin[key] !== undefined) return code
  }
  return null
}

// 定義の組 parts から、core 台帳に入れるまたぐ決まりの表を作る（食い違いは mediatedProblems が断ってから呼ぶ）
export const mediatedCatalogOf = (parts: CoreCatalogParts): MediatedCatalog => ({
  normalizeSteps: parts.normalizeSteps,
  followSteps: followOrder(parts),
  entryFollowSteps: parts.followSteps.flatMap(({ plugin, step }) => (isEntryStep(step) ? [{ plugin, step }] : [])),
  sentFollowSteps: parts.followSteps.flatMap(({ plugin, step }) => (isSentStep(step) ? [{ plugin, step }] : [])),
  endedFollowSteps: parts.followSteps.flatMap(({ plugin, step }) => (isEndedStep(step) ? [{ plugin, step }] : [])),
  irreversibleTypes: new Set(parts.pageTypes.filter(t => parts.irreversibleTypes.some(is => is(t))).map(t => t.id)),
})

// 定義の組 parts の、またぐ決まりの食い違い
export function mediatedProblems(parts: CoreCatalogParts): Problem[] {
  const problems: Problem[] = []
  const subjects = new Set<string>(parts.subjects.map(s => s.id))
  const subjectDefs = new Map(parts.subjects.map(s => [s.id, s]))
  // 送ってよいプラグインは、レシーバーだけが書く
  for (const a of parts.actions)
    if (a.receivesFrom !== undefined && !a.receives) problems.push(problem("E084", { id: a.id }))
  // アクションの対象と writes に書ける種類は、アクションと同じプラグインの種類か、持ち主が writableBy に許した種類（"any" ならどのプラグインにも）
  for (const a of parts.actions) {
    const owner = splitId(a.id).owner
    for (const ref of [a.target, ...(a.writes ?? [])]) {
      const def = subjectDefs.get(ref)
      if (
        def &&
        splitId(ref).owner !== owner &&
        !(owner !== null && (def.writableBy === "any" || def.writableBy?.includes(owner)))
      )
        problems.push(problem("E058", { id: a.id, ref }))
    }
  }
  // フォローステップが書く種類は、台帳にある、自分のプラグインの種類（番号を振る種類は、作れないが直す・消すはできる。作るのは行うときに断る）。
  // 自分に返ってくる鎖は作らない（自分が返した変わりには応じないので、自分が書く種類を自分で見るのは鎖に数えない）
  for (const { plugin, step } of parts.followSteps)
    for (const ref of step.writes) {
      if (!subjects.has(ref)) problems.push(problem("E079", { plugin, ref }))
      else if (splitId(ref).owner !== plugin) problems.push(problem("E078", { plugin, ref }))
    }
  // フォローステップが中を書くバックヤードは、台帳にある、自分のプラグインが定義したバックヤード
  const backyards = new Set(parts.backyards.map(d => d.id))
  for (const { plugin, step } of parts.followSteps)
    for (const ref of step.backyards ?? [])
      if (!backyards.has(ref) || splitId(ref).owner !== plugin) problems.push(problem("E320", { plugin, ref }))
  const loop = followLoop(parts)
  if (loop) problems.push(problem("E080", { loop: loop.join(" -> ") }))
  // 結び付くレコードの鍵は、その種類の鍵
  for (const s of parts.subjects)
    if (s.boundEntry !== undefined && !(s.boundEntry in (s.keys ?? {})))
      problems.push(problem("E135", { id: s.id, key: s.boundEntry }))
  // 後読みフィールドは、レコードの一番上のフィールドで、抜いた行の形が作れる
  for (const s of parts.subjects)
    for (const why of heldLaterProblems(s)) problems.push(problem("E171", { id: s.id, why }))
  // アーカイブの元になる種類は、ほかの物と一緒に消えない
  for (const s of parts.subjects)
    for (const field of ["boundEntry", "boundRecords"] as const)
      if (s.archive !== undefined && s[field] !== undefined) problems.push(problem("E165", { id: s.id, field }))
  // 版の移し替えは、1 から一つ前の版までが揃い、ほかの版を持たない
  for (const [kind, defs] of [
    ["item", parts.items],
    ["pageType", parts.pageTypes],
    ["subject", parts.subjects],
  ] as const)
    for (const d of defs as readonly Versioned[]) problems.push(...migrateProblems(kind, d))
  return problems
}

// 定義の組 parts の、またぐ決まりの warning。
// 見る種類・バックヤード・ページのタイプを id で指して、台帳に無ければ残す。
// 見る種類をメソッドで指したステップは、答える種類が無くても warning を出さない（その種類を持つプラグインを入れない組み合わせは普通にある）
export function mediatedWarnings(parts: CoreCatalogParts): Warning[] {
  const subjectIds = new Set(parts.subjects.map(d => d.id))
  const backyards = new Set(parts.backyards.map(d => d.id))
  const pageTypes = new Set(parts.pageTypes.map(t => t.id))
  const missing = (step: AnyFollowStepDef): string | undefined => {
    const w = step.watches
    if (typeof w === "string") return subjectIds.has(w) ? undefined : w
    if ("booksIn" in w) return backyards.has(w.booksIn) ? undefined : w.booksIn
    if ("pagesOfType" in w) return pageTypes.has(w.pagesOfType) ? undefined : w.pagesOfType
    return undefined
  }
  return parts.followSteps.flatMap(f => {
    const kind = missing(f.step)
    return kind === undefined ? [] : [warning("W034", f.plugin, { plugin: f.plugin, kind })]
  })
}

// フォローステップ step が、ブック・ページを見る物か（ブック・ページを見るステップは、ほかのステップから応じられないので、依る向きの鎖の始まりにだけなる）
const isEntryStep = (step: AnyFollowStepDef): step is EntryFollowStepDef =>
  typeof step.watches === "object" && ("booksIn" in step.watches || "pagesOfType" in step.watches)

// フォローステップ step が、送ったアノテーションを見る物か（ほかのステップから応じられないので、ブック・ページを見るステップと同じく鎖の始まりにだけなる）
const isSentStep = (step: AnyFollowStepDef): step is SentFollowStepDef =>
  typeof step.watches === "object" && "sentAnnotations" in step.watches

// フォローステップ step が、待たなくなったアノテーションを見る物か（送ったアノテーションを見るステップと同じく鎖の始まりにだけなる）
const isEndedStep = (step: AnyFollowStepDef): step is AwaitingEndedFollowStepDef =>
  typeof step.watches === "object" && "awaitingEnded" in step.watches

// フォローステップ step が見る種類の、台帳 parts にある物の id（名前で指したならその種類、メソッドで指したならそのメソッドを持つ種類の全部）
function watchedOf(parts: CoreCatalogParts, step: AnyFollowStepDef): readonly string[] {
  if (isEntryStep(step) || isSentStep(step) || isEndedStep(step)) return []
  const { watches } = step
  if (typeof watches === "string") return parts.subjects.some(d => d.id === watches) ? [watches] : []
  return parts.subjects.filter(d => d[watches.having] !== undefined).map(d => d.id)
}

// フォローステップの依る向き: ステップ i が書く種類を見る、ほかのステップの並び（i が先に当たる。ステップは自分が返した変わりには応じないので、自分は入れない）
function followNext(parts: CoreCatalogParts): number[][] {
  const steps = parts.followSteps
  const watched = steps.map(f => watchedOf(parts, f.step))
  return steps.map(({ step }, i) =>
    steps.flatMap((_, j) =>
      j !== i && watched[j]?.some(w => (step.writes as readonly string[]).includes(w)) ? [j] : [],
    ),
  )
}

// フォローステップの、自分に返ってくる鎖（見る種類の並び。最初と最後が同じ）。無ければ null
function followLoop(parts: CoreCatalogParts): string[] | null {
  const next = followNext(parts)
  const state: ("open" | "done" | undefined)[] = []
  const path: number[] = []
  const visit = (i: number): number[] | null => {
    if (state[i] === "done") return null
    if (state[i] === "open") return [...path.slice(path.indexOf(i)), i]
    state[i] = "open"
    path.push(i)
    for (const j of next[i] ?? []) {
      const found = visit(j)
      if (found) return found
    }
    path.pop()
    state[i] = "done"
    return null
  }
  for (const i of parts.followSteps.keys()) {
    const found = visit(i)
    if (found) return found.map(j => watchedOf(parts, (parts.followSteps[j] as PluginFollowStep).step).join("|"))
  }
  return null
}

// フォローステップを当てる順: 見る種類が台帳にある物だけを、ある種類を書くステップが、それを見るステップより先になるように並べる（それ以外の順は定義の並びから決まる）。
// 見る種類を台帳の id に解いた物を添える。輪は mediatedProblems が断ってから呼ぶ
function followOrder(parts: CoreCatalogParts): readonly CatalogFollowStep[] {
  const next = followNext(parts)
  const done = new Set<number>()
  const order: number[] = []
  const visit = (i: number) => {
    if (done.has(i)) return
    done.add(i)
    for (const j of next[i] ?? []) visit(j)
    order.push(i)
  }
  for (const i of parts.followSteps.keys()) visit(i)
  return order
    .reverse()
    .flatMap(i => {
      const f = parts.followSteps[i]
      return f && !isEntryStep(f.step) && !isSentStep(f.step) && !isEndedStep(f.step)
        ? [{ plugin: f.plugin, step: f.step, watched: watchedOf(parts, f.step) }]
        : []
    })
    .filter(f => f.watched.length > 0)
}

// 定義 d の版と移し替えの関数の決まり: 版は 1 以上の整数（E168）。版 2 以上は 1 から一つ前の版までの関数を持ち（E166）、それ以外の版の関数を持たない（E167）
function migrateProblems(kind: string, d: Versioned): Problem[] {
  const version = d.version ?? 1
  if (!Number.isInteger(version) || version < 1) return [problem("E168", { kind, id: d.id, version: `${version}` })]
  const steps = Object.keys(d.migrate ?? {})
  const missing = Array.from({ length: version - 1 }, (_, i) => i + 1).filter(v => d.migrate?.[v] === undefined)
  const stray = steps.filter(k => !(Number.isInteger(Number(k)) && Number(k) >= 1 && Number(k) < version))
  return [
    ...missing.map(from => problem("E166", { kind, id: d.id, version: `${version}`, from: `${from}` })),
    ...stray.map(from => problem("E167", { kind, id: d.id, version: `${version}`, from })),
  ]
}
