// 書き込みで新しく入った参照の先が在るかの確かめ（performIn が、行ったあとに見る）。
// 見るのは定義が答える参照だけ: 形の drawsFrom のページ・対象の定義の refers のレコード・assetsOf のアセット（ページのタイプ・対象の定義・利用者の設定の項目・アノテーションの種類が答える）
import type { Annotations } from "./annotation"
import type { CoreCatalog } from "./core-catalog"
import { isHeld } from "./folders"
import { idInText } from "./id-in-text"
import type { PerformedIn, World } from "./perform-world"
import { type ItemPage, pagesDrawnOn } from "./placed"
import { NO_RECORD, REMOVED } from "./records"
import type { Page } from "./schema/page"

const PAGE_GONE = (page: string, to: string) =>
  `${idInText(page)} would draw from ${idInText(to)}, which is not in the library`
const RECORD_GONE = (subject: string, record: string, to: { subject: string; id: string }) =>
  `${subject} ${idInText(record)} would refer to ${to.subject} ${idInText(to.id)}, which does not exist`
const ASSET_GONE = (where: string, asset: string) =>
  `${where} would point at image ${idInText(asset)}, which is not on this host (import it first)`

// 行った結果 done で新しく入った参照（前の答えに無かった物）の先が無ければ、その断りの文（無ければ undefined）。前から在る切れた参照は断らない。
// ページは書庫のどこか（ゴミ箱・読めない物のフォルダの中も）に在れば在るとし、同じ書き込みで足した物も在る・消した物は無いとする。
// レコードは、読み口も種類の表も無い（画面が持たない）種類なら見ない（常駐が見る）。アセットは、在るかの読み口（world.hasAsset）があるときだけ見る
export function goneReferredIn(catalog: CoreCatalog, world: World, done: PerformedIn): string | undefined {
  if (!done.ok) return undefined
  return gonePagesIn(catalog, world, done) ?? goneRecordsIn(catalog, world, done) ?? goneAssetsIn(catalog, world, done)
}

type Done = Extract<PerformedIn, { ok: true }>

function gonePagesIn(catalog: CoreCatalog, world: World, done: Done): string | undefined {
  const pages = done.changes?.pages ?? {}
  const pageIn = (id: string) => (id in pages ? pages[id] !== REMOVED : id in world.pages)
  for (const [id, row] of Object.entries(pages)) {
    if (row === REMOVED || !isHeld(row)) continue
    const before = new Set(heldBefore(world, id).flatMap(was => pagesDrawnOn(catalog, was as ItemPage)))
    const gone = pagesDrawnOn(catalog, row as ItemPage).find(to => !before.has(to) && !pageIn(to))
    if (gone !== undefined) return PAGE_GONE(id, gone)
  }
  return undefined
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
    const before = new Set(
      refersOf(catalog, c.subject, recordBefore(world, c.subject, c.id)).map(r => `${r.subject}\u0000${r.id}`),
    )
    for (const r of refersOf(catalog, c.subject, c.record)) {
      if (before.has(`${r.subject}\u0000${r.id}`)) continue
      const to = recordOf(r.subject, r.id)
      if (to === undefined || to === REMOVED || to === NO_RECORD) return RECORD_GONE(c.subject, c.id, r)
    }
  }
  return undefined
}

function goneAssetsIn(catalog: CoreCatalog, world: World, done: Done): string | undefined {
  const has = world.hasAsset
  if (!has) return undefined
  const gone = (before: readonly string[], after: readonly string[]) => {
    const was = new Set(before)
    return after.find(id => !was.has(id) && !has(id))
  }
  for (const [id, row] of Object.entries(done.changes?.pages ?? {})) {
    if (row === REMOVED || !isHeld(row)) continue
    const found = gone(
      heldBefore(world, id).flatMap(was => pageAssetsOf(catalog, was)),
      pageAssetsOf(catalog, row as Page),
    )
    if (found !== undefined) return ASSET_GONE(idInText(id), found)
  }
  for (const c of done.records ?? []) {
    if (c.record === REMOVED) continue
    const found = gone(
      recordAssetsOf(catalog, c.subject, recordBefore(world, c.subject, c.id)),
      recordAssetsOf(catalog, c.subject, c.record),
    )
    if (found !== undefined) return ASSET_GONE(`${c.subject} ${idInText(c.id)}`, found)
  }
  for (const [id, value] of Object.entries(done.settings ?? {})) {
    const def = catalog.userSettings.get(id)
    const of = (v: unknown) => answered(() => (v === undefined ? [] : (def?.assetsOf?.(v as never) ?? [])))
    const found = gone(of(world.settings[id]), of(value))
    if (found !== undefined) return ASSET_GONE(`setting ${id}`, found)
  }
  const lists = (before: Annotations | undefined, after: Annotations | undefined, label: (id: string) => string) => {
    for (const [id, list] of Object.entries(after ?? {})) {
      const found = gone(annotationAssetsOf(catalog, before?.[id]), annotationAssetsOf(catalog, list))
      if (found !== undefined) return ASSET_GONE(label(id), found)
    }
    return undefined
  }
  const pageNotes = lists(world.annotations, done.annotations, id => `a note on ${idInText(id)}`)
  if (pageNotes) return pageNotes
  const bookNotes = lists(
    Object.fromEntries(Object.keys(done.bookAnnotations ?? {}).map(id => [id, world.bookAnnotations?.(id) ?? []])),
    done.bookAnnotations,
    id => `a note on ${idInText(id)}`,
  )
  if (bookNotes) return bookNotes
  for (const c of done.recordAnnotations ?? []) {
    const found = gone(
      annotationAssetsOf(catalog, world.recordAnnotations?.(c.subject, c.id)),
      annotationAssetsOf(catalog, c.annotations),
    )
    if (found !== undefined) return ASSET_GONE(`a note on ${c.subject} ${idInText(c.id)}`, found)
  }
  return undefined
}

// 書き込みの前の、中身を持つページの行（無い・ページメタだけなら空）
function heldBefore(world: World, id: string): Page[] {
  const was = world.pages[id]
  return was !== undefined && isHeld(was) ? [was as Page] : []
}

const recordBefore = (world: World, subject: string, id: string): unknown =>
  world.source?.byId(subject, id) ?? world.records[subject]?.[id]

// 種類が引けず、在るかが分からないレコード
const UNKNOWN = Symbol("unknown record")

// 定義の関数 f の答え（投げたら無い。形の確かめは先に済んでいる）
function answered<T>(f: () => readonly T[]): readonly T[] {
  try {
    return f()
  } catch {
    return []
  }
}

const absent = (record: unknown) =>
  record === undefined || record === null || record === REMOVED || record === NO_RECORD

// 種類 subject のレコード record（無い・消したなら無い）が refers で答える参照
const refersOf = (
  catalog: CoreCatalog,
  subject: string,
  record: unknown,
): readonly { subject: string; id: string }[] =>
  absent(record) ? [] : answered(() => catalog.subjects.get(subject)?.refers?.(record as never) ?? [])

const recordAssetsOf = (catalog: CoreCatalog, subject: string, record: unknown): readonly string[] =>
  absent(record) ? [] : answered(() => catalog.subjects.get(subject)?.assetsOf?.(record as never, catalog) ?? [])

const pageAssetsOf = (catalog: CoreCatalog, page: Page): readonly string[] =>
  answered(() => catalog.pageTypes.get(page.type)?.assetsOf?.(page as never) ?? [])

// アノテーションの並び list（並びでなければ無い）が assetsOf で答えるアセット
function annotationAssetsOf(catalog: CoreCatalog, list: unknown): readonly string[] {
  if (!Array.isArray(list)) return []
  return list.flatMap(a => {
    const kind = (a as { annotation?: unknown } | null)?.annotation
    const def = typeof kind === "string" ? catalog.annotations.get(kind) : undefined
    return answered(() => def?.assetsOf?.((a as { props?: unknown }).props as never) ?? [])
  })
}
