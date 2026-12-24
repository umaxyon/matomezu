// 書き込みで新しく入った参照の先が在るかの確かめ（performIn が、行ったあとに見る）。
// 見るのは定義が答える参照だけ: 形の drawsFrom のページ・対象の定義の refers のレコード・assetsOf のアセット（ページのタイプ・対象の定義・利用者の設定の項目・アノテーションの種類が答える）・対象の定義の carryFilesOf の運搬ファイル
import type { Annotations } from "./annotation"
import { type AssetsInUse, annotationAssets, pageAssets, recordAssets, recordCarryFiles, settingAssets } from "./assets"
import type { CoreCatalog } from "./core-catalog"
import { isHeld } from "./folders"
import { idInText } from "./id-in-text"
import type { PerformedIn, World } from "./perform-world"
import { type ItemPage, slideOf, walkShapes } from "./placed"
import { NO_RECORD, REMOVED } from "./records"
import type { Page } from "./schema/page"

const PAGE_GONE = (page: string, to: string) =>
  `${idInText(page)} would draw from ${idInText(to)}, which is not in the library`
const RECORD_GONE = (subject: string, record: string, to: { subject: string; id: string }) =>
  `${subject} ${idInText(record)} would refer to ${to.subject} ${idInText(to.id)}, which does not exist`
const ASSET_GONE = (where: string, asset: string) =>
  `${where} would point at image ${idInText(asset)}, which is not on this host (import it first)`
const CARRY_FILE_GONE = (where: string, file: string) =>
  `${where} would point at carry file ${idInText(file)}, which is not on this host`
const UNANSWERED = (where: string) =>
  `${where} cannot be written: its plugin could not tell what it would point at (its drawsFrom, refers, assetsOf or carryFilesOf threw)`

// 行った結果 done で新しく入った参照（前の答えに無かった物）の先が無ければ、その断りの文（無ければ undefined）。前から在る切れた参照は断らない。
// ページは書庫のどこか（ゴミ箱・読めない物のフォルダの中も。常駐では world.hasPage で引く）に在れば在るとし、同じ書き込みで足した物も在る・消した物は無いとする。
// レコードは、読み口も種類の表も無い（画面が持たない）種類なら見ない（常駐が見る）。アセットと運搬ファイルは、在るかの読み口（world.hasAsset・world.hasCarryFile）があるときだけ見る。
// 書き込みのあとの物で定義の関数が投げたら（答えられなければ）断る。前の物でも投げていたなら、前から壊れていた物として通す。
// 定義が機能台帳に無い物（外したプラグインの付箋など）は数えない（ほかの物の書き込みを止めない）。消す書き込みは見ない
export function goneReferredIn(catalog: CoreCatalog, world: World, done: PerformedIn): string | undefined {
  if (!done.ok) return undefined
  return (
    gonePagesIn(catalog, world, done) ??
    goneRecordsIn(catalog, world, done) ??
    goneCarryFilesIn(catalog, world, done) ??
    goneAssetsIn(catalog, world, done)
  )
}

type Done = Extract<PerformedIn, { ok: true }>

// 定義の関数が答えた参照（threw: どれかの関数が投げた）
interface Answer<T> {
  ids: readonly T[]
  threw: boolean
}
const EMPTY: Answer<never> = { ids: [], threw: false }

// 前の答え before に無かった、あとの答え after の参照。あとで投げ、前で投げていなければ THREW
const THREW = Symbol("threw")
function freshIn<T>(before: Answer<T>, after: Answer<T>, key: (x: T) => string): readonly T[] | typeof THREW {
  if (after.threw && !before.threw) return THREW
  const was = new Set(before.ids.map(key))
  return after.ids.filter(x => !was.has(key(x)))
}
const same = (id: string) => id

// 定義の関数 f の答え（投げたら threw）
function answered<T>(f: () => readonly T[]): Answer<T> {
  try {
    return { ids: f(), threw: false }
  } catch {
    return { ids: [], threw: true }
  }
}

function gonePagesIn(catalog: CoreCatalog, world: World, done: Done): string | undefined {
  const pages = done.changes?.pages ?? {}
  const pageIn = (id: string) =>
    id in pages ? pages[id] !== REMOVED : id in world.pages || world.hasPage?.(id) === true
  for (const [id, row] of Object.entries(pages)) {
    if (row === REMOVED || !isHeld(row)) continue
    const fresh = freshIn(drawnOn(catalog, pageBefore(world, id)), drawnOn(catalog, row as Page), same)
    if (fresh === THREW) return UNANSWERED(idInText(id))
    const gone = fresh.find(to => !pageIn(to))
    if (gone !== undefined) return PAGE_GONE(id, gone)
  }
  return undefined
}

// ページ page（無ければ無い）の形の drawsFrom が答えるページ（形ごとに答える。機能台帳に無い形は数えない）
export function drawnOn(catalog: CoreCatalog, page: Page | undefined): Answer<string> {
  if (page === undefined) return EMPTY
  const p = page as ItemPage
  const ids: string[] = []
  let threw = false
  for (const { shape } of [...walkShapes(p), ...walkShapes({ ...p, items: slideOf(p) })]) {
    const def = catalog.items.get(shape.item)
    if (def?.kind !== "shape" || !def.drawsFrom) continue
    const of = def.drawsFrom
    const got = answered(() => of(shape))
    ids.push(...got.ids)
    threw ||= got.threw
  }
  return { ids, threw }
}

function goneRecordsIn(catalog: CoreCatalog, world: World, done: Done): string | undefined {
  const changed = new Map((done.records ?? []).map(c => [`${c.subject}\u0000${c.id}`, c.record]))
  const recordOf = (subject: string, id: string): unknown => {
    const key = `${subject}\u0000${id}`
    if (changed.has(key)) return changed.get(key)
    if (world.source) return world.source.byId(subject, id)
    const table = world.records[subject]
    return table === undefined ? UNKNOWN : table[id]
  }
  for (const c of done.records ?? []) {
    if (c.record === REMOVED) continue
    const fresh = freshIn(
      refersOf(catalog, c.subject, recordBefore(world, c.subject, c.id)),
      refersOf(catalog, c.subject, c.record),
      r => `${r.subject}\u0000${r.id}`,
    )
    if (fresh === THREW) return UNANSWERED(`${c.subject} ${idInText(c.id)}`)
    for (const r of fresh) {
      const to = recordOf(r.subject, r.id)
      if (to === undefined || to === REMOVED || to === NO_RECORD) return RECORD_GONE(c.subject, c.id, r)
    }
  }
  return undefined
}

// 新しく指した運搬ファイルが、このホストに無いレコードの断り（在るかの読み口〈world.hasCarryFile〉があるときだけ見る）
function goneCarryFilesIn(catalog: CoreCatalog, world: World, done: Done): string | undefined {
  const has = world.hasCarryFile
  if (!has) return undefined
  for (const c of done.records ?? []) {
    if (c.record === REMOVED || !catalog.subjects.get(c.subject)?.carryFilesOf) continue
    const where = `${c.subject} ${idInText(c.id)}`
    const of = (record: unknown) =>
      absent(record) ? EMPTY : unsureAsThrew(recordCarryFiles(catalog, c.subject, record))
    const fresh = freshIn(of(recordBefore(world, c.subject, c.id)), of(c.record), same)
    if (fresh === THREW) return UNANSWERED(where)
    const gone = fresh.find(id => !has(id))
    if (gone !== undefined) return CARRY_FILE_GONE(where, gone)
  }
  return undefined
}

function goneAssetsIn(catalog: CoreCatalog, world: World, done: Done): string | undefined {
  const has = world.hasAsset
  if (!has) return undefined
  const check = (where: string, before: Answer<string>, after: Answer<string>) => {
    const fresh = freshIn(before, after, same)
    if (fresh === THREW) return UNANSWERED(where)
    const gone = fresh.find(id => !has(id))
    return gone === undefined ? undefined : ASSET_GONE(where, gone)
  }
  for (const [id, row] of Object.entries(done.changes?.pages ?? {})) {
    if (row === REMOVED || !isHeld(row)) continue
    const found = check(idInText(id), pageAssetsOf(catalog, pageBefore(world, id)), pageAssetsOf(catalog, row as Page))
    if (found) return found
  }
  for (const c of done.records ?? []) {
    if (c.record === REMOVED) continue
    const of = (record: unknown) => recordAssetsOf(catalog, c.subject, record)
    const found = check(`${c.subject} ${idInText(c.id)}`, of(recordBefore(world, c.subject, c.id)), of(c.record))
    if (found) return found
  }
  for (const [id, value] of Object.entries(done.settings ?? {})) {
    const of = (v: unknown) => (v === undefined ? EMPTY : unsureAsThrew(settingAssets(catalog, id, v)))
    const found = check(`setting ${id}`, of(world.settings[id]), of(value))
    if (found) return found
  }
  const lists = (before: (id: string) => unknown, after: Annotations | undefined, label: (id: string) => string) => {
    for (const [id, list] of Object.entries(after ?? {})) {
      const found = check(label(id), annotationAssetsOf(catalog, before(id)), annotationAssetsOf(catalog, list))
      if (found) return found
    }
    return undefined
  }
  const note = (id: string) => `a note on ${idInText(id)}`
  const notes =
    lists(id => world.annotations[id], done.annotations, note) ??
    lists(id => world.bookAnnotations?.(id), done.bookAnnotations, note)
  if (notes) return notes
  for (const c of done.recordAnnotations ?? []) {
    const found = check(
      `a note on ${c.subject} ${idInText(c.id)}`,
      annotationAssetsOf(catalog, world.recordAnnotations?.(c.subject, c.id)),
      annotationAssetsOf(catalog, c.annotations),
    )
    if (found) return found
  }
  return undefined
}

// 書き込みの前の、中身を持つページの行（無い・ページメタだけなら undefined）
export function pageBefore(world: World, id: string): Page | undefined {
  const was = world.pages[id]
  return was !== undefined && isHeld(was) ? (was as Page) : undefined
}

// 書き込みの前のレコード（無ければ undefined）
export const recordBefore = (world: World, subject: string, id: string): unknown =>
  world.source?.byId(subject, id) ?? world.records[subject]?.[id]

// 種類が引けず、在るかが分からないレコード
const UNKNOWN = Symbol("unknown record")

const absent = (record: unknown) =>
  record === undefined || record === null || record === REMOVED || record === NO_RECORD

// assets.ts の答え（定義が在るときの、答えられない（sure が false）は、投げた）
const unsureAsThrew = (got: AssetsInUse): Answer<string> => ({ ids: got.ids, threw: !got.sure })

// 種類 subject のレコード record（無い・消したなら無い）が refers で答える参照（種類が機能台帳に無ければ数えない）
function refersOf(catalog: CoreCatalog, subject: string, record: unknown): Answer<{ subject: string; id: string }> {
  const of = catalog.subjects.get(subject)?.refers
  return absent(record) || !of ? EMPTY : answered(() => of(record as never))
}

const recordAssetsOf = (catalog: CoreCatalog, subject: string, record: unknown): Answer<string> =>
  absent(record) || !catalog.subjects.has(subject) ? EMPTY : unsureAsThrew(recordAssets(catalog, subject, record))

const pageAssetsOf = (catalog: CoreCatalog, page: Page | undefined): Answer<string> =>
  page === undefined || !catalog.pageTypes.has(page.type) ? EMPTY : unsureAsThrew(pageAssets(catalog, page))

// アノテーションの並び list（並びでなければ無い）が指すアセット（種類が機能台帳に無い物は数えない）
function annotationAssetsOf(catalog: CoreCatalog, list: unknown): Answer<string> {
  if (!Array.isArray(list)) return EMPTY
  const known = list.filter(a => {
    const kind = (a as { annotation?: unknown } | null)?.annotation
    return typeof kind === "string" && catalog.annotations.has(kind)
  })
  return unsureAsThrew(annotationAssets(catalog, known))
}
