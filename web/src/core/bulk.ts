// アクションバルク: 同期の 1 回の流れで行ったアクションの並び。順に行い、全部通るか全部断られ、変わった物は 1 つに合わせて 1 回で書く。
// 画面の行い直し（store の receive）と常駐のエンジンが、ここの performBulk で行う（画面がその場で行うのは、アクション 1 つずつの performIn）

import { type Annotations, withAnnotations } from "./annotation"
import type { BookAnnotationsOf } from "./book-annotation"
import type {
  ActionContext,
  ActionOn,
  AIEditTicketChange,
  LibraryAIEditTicketChange,
  RefreshRequest,
} from "./def/action"
import type { OwnedHostMessage } from "./def/follow-step"
import type { SentPayload } from "./def/payload"
import type { Folder, PageRow, TableChanges } from "./folders"
import { withChanges } from "./folders-changes"
import { type HistoryStep, type RowChange, rowChangesOf } from "./history"
import { applyPatch, patchOf } from "./patch"
import { type PerformedIn, performIn, type World } from "./perform-world"
import type { RecordAnnotationsChange, RecordAnnotationsOf } from "./record-annotation"
import { overlaid, sourceOf } from "./record-source"
import { type Counters, REMOVED, type RecordChange, withCounters, withRecords } from "./records"
import { sameData } from "./same"
import type { Settings } from "./settings"

// バルクの中のアクション 1 つ: アクションと引数と宛先と、それに前の結果を入れる fill、そのアクションの id の振り方・時点・日付・言語
export interface BulkAction {
  action: string
  args: unknown
  on?: ActionOn
  fill?: readonly BulkFill[]
  newId(): string
  now: string
  today: string
  lang?: ActionContext["lang"]
}

// 前に決めた時点 last のあとに、時計で now と読んだときの時点（ISO 8601 の UTC）: now が last より後なら now、後でなければ last の 1ms 後。
// マシンの時計は合わせ直しで後ろへ戻ることがあるので、同じ所で続けて決める時点が、前の時点より前や同じにならないようにする
export function laterThan(last: string, now: string): string {
  return Date.parse(now) > Date.parse(last) ? now : new Date(Date.parse(last) + 1).toISOString()
}

// 時点 at（ISO 8601）の、ここの暦の日付（YYYY-MM-DD。ActionContext の today）
export function localDateOf(at: string): string {
  const d = new Date(at)
  const two = (n: number) => String(n).padStart(2, "0")
  return `${String(d.getFullYear()).padStart(4, "0")}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

// 送られたアクション 1 つ（行ったときに振った id の並び ids と時点 now・日付 today を持つ）を、行う形にする。id が尽きたら spareId で振り、
// 時点が無ければ now。日付が無ければ、その時点のここの暦の日付（時点と日付は同じ時点から決まる）
export function bulkActionOf(
  sent: {
    action: string
    args: unknown
    on?: ActionOn | undefined
    fill?: readonly BulkFill[] | undefined
    ids?: readonly string[] | undefined
    now?: string | undefined
    today?: string | undefined
  },
  spareId: () => string,
  now: string,
  lang?: ActionContext["lang"],
): BulkAction {
  const ids = [...(sent.ids ?? [])]
  const at = sent.now ?? now
  return {
    action: sent.action,
    args: sent.args,
    ...(sent.on ? { on: sent.on } : {}),
    ...(sent.fill?.length ? { fill: sent.fill } : {}),
    newId: () => ids.shift() ?? spareId(),
    now: at,
    today: sent.today ?? localDateOf(at),
    ...(lang ? { lang } : {}),
  }
}

// fill の 1 つ: バルクの中のアクションの引数か宛先に、行う前に、前のアクションの結果を入れる指図。result 番目（0 から。そのアクションより前）のアクションが返した結果
// （path が有れば、そこを . で区切ってたどった値。並びの中は番号で指す）を、into（args. のあとに . で区切った場所か、on.book・on.page・on.record）に入れる。
// on.record に入れるときは、そのアクションの on に書いた subject（レコードのアノテーションの種類）を残す。
// 行うときに振る id（作ったバインダなど）を、あとのアクションに渡すため
export interface BulkFill {
  into: string
  result: number
  path?: string
}

const ON_KEYS = ["book", "page", "record"] as const

// path を . で区切ってたどった、value の中の値（たどれなければ undefined）
function valueAt(value: unknown, path: string | undefined): unknown {
  let got = value
  for (const key of path === undefined || path === "" ? [] : path.split(".")) {
    if (got === null || typeof got !== "object" || !Object.hasOwn(got, key)) return undefined
    got = (got as Record<string, unknown>)[key]
  }
  return got
}

// value の、keys の場所を v にした写し（途中に無い所は物を作る。物でも並びでもない値の中には入れられないので undefined）
function withValueAt(value: unknown, keys: readonly string[], v: unknown): unknown {
  const [key, ...rest] = keys
  if (key === undefined) return v
  const here = value === undefined ? {} : value
  if (here === null || typeof here !== "object") return undefined
  const next = withValueAt((here as Record<string, unknown>)[key], rest, v)
  if (next === undefined) return undefined
  if (Array.isArray(here)) {
    const at = Number(key)
    if (!Number.isInteger(at) || at < 0 || at > here.length) return undefined
    return here.map((x, i) => (i === at ? next : x)).concat(at === here.length ? [next] : [])
  }
  return { ...here, [key]: next }
}

// fills を results（前のアクションの結果）で当てた、引数と宛先。当てられなければ、AI に見せる断りの文
export function filled(
  args: unknown,
  on: ActionOn | undefined,
  fills: readonly BulkFill[],
  results: readonly unknown[],
): { args: unknown; on: ActionOn | undefined } | { refused: string } {
  let out = { args, on }
  for (const fill of fills) {
    if (!Number.isInteger(fill.result) || fill.result < 0 || fill.result >= results.length)
      return {
        refused:
          results.length === 0
            ? "fill: the first action of a bulk has no earlier result"
            : `fill: result ${fill.result} is not an earlier action in the bulk (0 to ${results.length - 1})`,
      }
    const v = valueAt(results[fill.result], fill.path)
    if (v === undefined)
      return {
        refused:
          fill.path === undefined
            ? `fill: action ${fill.result} returned no result`
            : `fill: the result of action ${fill.result} has no ${fill.path}`,
      }
    const [head, ...keys] = fill.into.split(".")
    if (head === "on") {
      const key = ON_KEYS.find(k => keys.length === 1 && keys[0] === k)
      if (key === undefined) return { refused: `fill: into on takes on.book, on.page or on.record, not ${fill.into}` }
      if (typeof v !== "string")
        return { refused: `fill: on.${key} takes an id (a string), not what ${fill.result} gave` }
      const subject = key === "record" && out.on !== undefined && "subject" in out.on ? out.on.subject : undefined
      out = { ...out, on: (subject === undefined ? { [key]: v } : { record: v, subject }) as ActionOn }
      continue
    }
    if (head !== "args" || keys.length === 0 || keys.includes(""))
      return { refused: `fill: into is args.<place> or on.<book|page|record>, not ${fill.into}` }
    const next = withValueAt(out.args, keys, v)
    if (next === undefined) return { refused: `fill: ${fill.into} cannot be put in the args` }
    out = { ...out, args: next }
  }
  return out
}

type Done = Extract<PerformedIn, { ok: true }>
type NotDone = Exclude<PerformedIn, { ok: true }>

// AI 編集チケットの変え方 1 つと、それを返したアクションの対象の種類（変え方は種類ごとに当てる）
interface BulkTicketChange {
  subject: string
  change: AIEditTicketChange
}

// アクションの宛先の種類 target のアクションが返した変え方 change の、チケットの種類と変え方（書庫が対象のアクションは、変え方に書いた種類）
function ticketOf(target: string, change: AIEditTicketChange | LibraryAIEditTicketChange): BulkTicketChange {
  if (!("subject" in change)) return { subject: target, change }
  const { subject, ...rest } = change
  return { subject, change: rest }
}

// 書庫の履歴に入るアクションか（書庫が対象で、画面の履歴に入れない印 history: false の無いアクション。ほかのアクションの変更は、ステージエントリの画面の履歴に入る）
export const entersLibraryHistory = (action: { target: string; history?: false } | undefined): boolean =>
  action?.target === "library" && action.history !== false

// アクションバルクのうち、書庫の履歴に入るアクションが変えたページとフォルダごとの、前と後（最初のそのアクションの前の値と、それに、そのアクションたちの変えた分だけを
// 行った値。同じ物をほかのアクションも変えていたら、その分は後の値に入らない）
export type LibraryRows = Pick<HistoryStep, "pages" | "folders">

// 表 table の行 id を変えていない、前と後（無ければ none）
function unchanged<T>(table: Readonly<Record<string, T>>, id: string): RowChange<T> {
  const was = table[id] ?? "none"
  return { before: was, after: was }
}

// 書庫の履歴に入るアクションが、同じ物をもう一度変えた分 next を、それまでの分 had に重ねた前と後。後の値は、それまでの後の値に、今回の違い（Patch）だけを当てた物
// （その間にほかのアクションが変えた分を、入れない）
function joined<T>(had: RowChange<T> | undefined, next: RowChange<T>): RowChange<T> {
  if (!had) return next
  const side = (v: T | "none") => (v === "none" ? undefined : v)
  const made = patchOf(side(next.before), side(next.after))
  const after = made ? (applyPatch(side(had.after), made) as T | undefined) : side(had.after)
  return { before: had.before, after: after ?? "none" }
}

// performBulk の結果。library は、changes のうち書庫の履歴に入るアクションが変えた物（無ければ持たない）。通れば、アクションごとの結果と、合わせた変更（ページとフォルダは最初の前から最後の後へ。バルクの中で作って消した物は持たない）
export type PerformedBulk<R = never> =
  | {
      ok: true
      results: readonly unknown[]
      changes?: TableChanges
      library?: LibraryRows
      settings?: Settings
      annotations?: Annotations
      recordAnnotations?: readonly RecordAnnotationsChange[] // アノテーションが変わったレコードの、最後の並び（レコード 1 件に 1 つ）
      bookAnnotations?: Annotations // アノテーションが変わったブック・ブックの外のバインダの、最後の並び（空の並びは全部無くなった）
      records?: readonly RecordChange[]
      counters?: Counters
      aiEditTickets?: readonly BulkTicketChange[]
      payloads?: readonly SentPayload[]
      refreshRequest?: RefreshRequest // バルクの中のアクションが返したリフレッシュリクエスト（1 つまで）
      // records のうち、フォローステップが応じて変えたレコード（バルクの中のどのアクションで応じたかを問わない）
      followed?: readonly { subject: string; id: string }[]
      // changes のうち、フォローステップがバックヤードの中で変えたページとフォルダの、バルクの前の値と、バルクのアクションが自分で変えた分だけを当てた値
      // （応じた分は画面の履歴に入れないので、よその窓はこの後の値までを、まだ見ていない変更にする）
      actionRows?: LibraryRows
      // そのうち、アクションの分だけを当てた値が前と同じ物の id（常駐は、AI 編集チケットの見られていない物に入れない）
      followOnly?: readonly string[]
      hostMessages?: readonly OwnedHostMessage[]
    }
  | ((NotDone | R) & { at: number })

// 全部のページのアノテーションの読み口 all に、バルクの中で変えたページの並び changed（空の並びは全部無くなった）を重ねた読み口（引くまで読まない）
const allAnnotationsOf =
  (all: () => Annotations, changed: Annotations | undefined): (() => Annotations) =>
  () =>
    withAnnotations(all(), changed)

// レコードのアノテーションの読み口 of に、バルクの中で変えたレコードの並び changed を重ねた読み口
const recordAnnotationsOver =
  (of: RecordAnnotationsOf, changed: ReadonlyMap<string, RecordAnnotationsChange>): RecordAnnotationsOf =>
  (subject, id) =>
    changed.get(`${subject}\n${id}`)?.annotations ?? of(subject, id)

// ブックのアノテーションの読み口 of に、バルクの中で変えたブックの並び changed を重ねた読み口
const bookAnnotationsOver =
  (of: BookAnnotationsOf, changed: Annotations): BookAnnotationsOf =>
  book =>
    Object.hasOwn(changed, book) ? (changed[book] ?? []) : of(book)

// アノテーションの有るレコードの全部の読み口 all に、バルクの中で変えたレコードの並び changed を重ねた読み口（引くまで読まない）
const allRecordAnnotationsOver =
  (
    all: () => readonly RecordAnnotationsChange[],
    changed: ReadonlyMap<string, RecordAnnotationsChange>,
  ): (() => readonly RecordAnnotationsChange[]) =>
  () => [...all().filter(c => !changed.has(`${c.subject}\n${c.id}`)), ...changed.values()]

// ページが書庫に在るかの読み口 has（バルクの前の様子を答える）に、バルクの中で変えたページ changed を重ねた読み口
const hasPageOver =
  (has: (id: string) => boolean, changed: TableChanges["pages"]): ((id: string) => boolean) =>
  id =>
    Object.hasOwn(changed, id) ? changed[id] !== REMOVED : has(id)

// アクション 1 つを行った後に、そのアクションを断るかを問う所（常駐の編集ロックなど。before と after はそのアクションの前と後の状態）
export type BulkCheck<R> = (i: number, before: World, after: World, done: Done) => R | undefined

// world の上で steps を順に行う。前のアクションが変えた物は、あとのアクションから変えた後の値で見える（レコードの読み口にも重ねる）。
// どれかが断られたら（check が断っても）、何番目か（at）と断りを返し、何も変えない
export function performBulk<R extends { ok: false } = never>(
  world: World,
  steps: readonly BulkAction[],
  ctx: Omit<ActionContext, "newId" | "now" | "today" | "naming">,
  check?: BulkCheck<R>,
): PerformedBulk<R> {
  const base = world.source ?? sourceOf(world.records)
  let now = world
  let written: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {} // バルクの中で書いたレコード（種類 → id → レコードか REMOVED）
  const results: unknown[] = []
  let pages: Record<string, TableChanges["pages"][string]> = {}
  let folders: Record<string, TableChanges["folders"][string]> = {}
  let settings: Settings | undefined
  let annotations: Annotations | undefined
  const recordNotes = new Map<string, RecordAnnotationsChange>() // バルクの中で変えたレコードのアノテーション（種類と id → 最後の並び）
  let bookNotes: Annotations = {} // バルクの中で変えたブックのアノテーション（ブックの id → 最後の並び）
  let records: RecordChange[] = []
  let counters: Counters | undefined
  const tickets: BulkTicketChange[] = []
  const payloads: SentPayload[] = []
  let refresh: RefreshRequest | undefined
  const hostMessages: OwnedHostMessage[] = []
  const followed = new Map<string, { subject: string; id: string }>()
  // バルクの中のアクションが自分で変えたページ・フォルダの、バルクの前の値と、その変えた分だけを当てた値（joined）と、フォローステップが変えた id
  const ownPages: Record<string, RowChange<PageRow>> = {}
  const ownFolders: Record<string, RowChange<Folder>> = {}
  const followTouched = new Set<string>()
  const libraryPages: Record<string, RowChange<PageRow>> = {}
  const libraryFolders: Record<string, RowChange<Folder>> = {}
  for (const [i, step] of steps.entries()) {
    const resolved = filled(step.args, step.on, step.fill ?? [], results)
    if ("refused" in resolved) return { ok: false, reason: "refused", detail: resolved.refused, at: i }
    const done = performIn(
      {
        ...now,
        source: overlaid(ctx.catalog, base, written),
        ...(world.allAnnotations ? { allAnnotations: allAnnotationsOf(world.allAnnotations, annotations) } : {}),
        ...(world.recordAnnotations
          ? { recordAnnotations: recordAnnotationsOver(world.recordAnnotations, recordNotes) }
          : {}),
        bookAnnotations: bookAnnotationsOver(world.bookAnnotations ?? (() => []), bookNotes),
        ...(world.allBookAnnotations
          ? { allBookAnnotations: allAnnotationsOf(world.allBookAnnotations, bookNotes) }
          : {}),
        ...(world.allRecordAnnotations
          ? { allRecordAnnotations: allRecordAnnotationsOver(world.allRecordAnnotations, recordNotes) }
          : {}),
        ...(world.hasPage ? { hasPage: hasPageOver(world.hasPage, pages) } : {}),
      },
      step.action,
      resolved.args,
      resolved.on,
      {
        ...ctx,
        ...(step.lang ? { lang: step.lang } : {}),
        newId: () => step.newId(),
        now: step.now,
        today: step.today,
      },
    )
    if (!done.ok) return { ...done, at: i }
    const after: World = {
      ...now,
      ...(done.changes ? withChanges(now, done.changes) : {}),
      settings: done.settings ?? now.settings,
      annotations: withAnnotations(now.annotations, done.annotations),
      records: withRecords(now.records, done.records ?? []),
      counters: withCounters(now.counters, done.counters),
    }
    const refused = check?.(i, now, after, done)
    if (refused) return { ...refused, at: i }
    results.push(done.result)
    if (done.changes) {
      pages = { ...pages, ...done.changes.pages }
      folders = { ...folders, ...done.changes.folders }
      const own = done.actionChanges ?? done.changes
      for (const id of done.followedRowIds ?? []) followTouched.add(id)
      const ownRows = rowChangesOf(now, own)
      for (const [id, r] of Object.entries(ownRows.pages))
        ownPages[id] = joined(ownPages[id] ?? unchanged(world.pages, id), r)
      for (const [id, r] of Object.entries(ownRows.folders))
        ownFolders[id] = joined(ownFolders[id] ?? unchanged(world.folders, id), r)
      if (entersLibraryHistory(ctx.catalog.actions.get(step.action))) {
        for (const [id, r] of Object.entries(ownRows.pages)) libraryPages[id] = joined(libraryPages[id], r)
        for (const [id, r] of Object.entries(ownRows.folders)) libraryFolders[id] = joined(libraryFolders[id], r)
      }
    }
    if (done.settings) settings = done.settings
    if (done.annotations) annotations = { ...annotations, ...done.annotations }
    for (const c of done.recordAnnotations ?? []) recordNotes.set(`${c.subject}\n${c.id}`, c)
    if (done.bookAnnotations) bookNotes = { ...bookNotes, ...done.bookAnnotations }
    if (done.records) {
      for (const c of done.records)
        written = { ...written, [c.subject]: { ...(written[c.subject] ?? {}), [c.id]: c.record } }
      const replaced = new Set(done.records.map(c => `${c.subject}\n${c.id}`))
      records = [...records.filter(c => !replaced.has(`${c.subject}\n${c.id}`)), ...done.records]
    }
    if (done.counters) counters = withCounters(counters ?? {}, done.counters)
    const subject = ctx.catalog.actions.get(step.action)?.target ?? ""
    for (const change of done.aiEditTickets ?? []) tickets.push(ticketOf(subject, change))
    payloads.push(...(done.payloads ?? []))
    if (done.refreshRequest) {
      if (refresh) return { ok: false, reason: "refused", detail: "one refresh request in a bulk", at: i }
      refresh = done.refreshRequest
    }
    hostMessages.push(...(done.hostMessages ?? []))
    for (const c of done.followed ?? []) followed.set(`${c.subject}\n${c.id}`, c)
    now = after
  }
  // 作って消したページ・フォルダ・レコードは、前も後も無いので持たない
  const kept = <T>(rows: Record<string, T | typeof REMOVED>, had: Readonly<Record<string, unknown>>) =>
    Object.fromEntries(Object.entries(rows).filter(([id, r]) => r !== REMOVED || id in had))
  const changes = { pages: kept(pages, world.pages), folders: kept(folders, world.folders) }
  const keptRecords = records.filter(c => c.record !== REMOVED || base.byId(c.subject, c.id) !== undefined)
  const followedKept = [...followed.values()].filter(f =>
    keptRecords.some(c => c.subject === f.subject && c.id === f.id),
  )
  const changed = Object.keys(changes.pages).length > 0 || Object.keys(changes.folders).length > 0
  // 書庫の履歴に入るアクションが作って消した物は、前も後も無いので持たない
  const changedRows = <T>(rows: Record<string, RowChange<T>>) =>
    Object.fromEntries(Object.entries(rows).filter(([, r]) => r.before !== "none" || r.after !== "none"))
  const library = { pages: changedRows(libraryPages), folders: changedRows(libraryFolders) }
  const followedRowsOf = <T>(table: Readonly<Record<string, T>>, own: Record<string, RowChange<T>>, changed: object) =>
    Object.fromEntries(
      [...followTouched].flatMap(id => (id in changed ? [[id, own[id] ?? unchanged(table, id)] as const] : [])),
    )
  const actionRows = {
    pages: followedRowsOf(world.pages, ownPages, changes.pages),
    folders: followedRowsOf(world.folders, ownFolders, changes.folders),
  }
  // アクションの分だけを当てた値が前と同じ物（窓の unseen.ts と同じ決め方）
  const followOnly = [...Object.entries(actionRows.pages), ...Object.entries(actionRows.folders)].flatMap(
    ([id, r]: [string, RowChange<unknown>]) => (sameData(r.before, r.after) ? [id] : []),
  )
  return {
    ok: true,
    results,
    ...(changed ? { changes } : {}),
    ...(Object.keys(library.pages).length + Object.keys(library.folders).length > 0 ? { library } : {}),
    ...(settings ? { settings } : {}),
    ...(annotations ? { annotations } : {}),
    ...(recordNotes.size > 0 ? { recordAnnotations: [...recordNotes.values()] } : {}),
    ...(Object.keys(bookNotes).length > 0 ? { bookAnnotations: bookNotes } : {}),
    ...(keptRecords.length > 0 ? { records: keptRecords } : {}),
    ...(counters ? { counters } : {}),
    ...(tickets.length > 0 ? { aiEditTickets: tickets } : {}),
    ...(payloads.length > 0 ? { payloads } : {}),
    ...(refresh ? { refreshRequest: refresh } : {}),
    ...(followedKept.length > 0 ? { followed: followedKept } : {}),
    ...(Object.keys(actionRows.pages).length + Object.keys(actionRows.folders).length > 0 ? { actionRows } : {}),
    ...(followOnly.length > 0 ? { followOnly } : {}),
    ...(hostMessages.length > 0 ? { hostMessages } : {}),
  }
}
