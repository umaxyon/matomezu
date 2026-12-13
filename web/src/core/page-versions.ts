// ページの定義の版（データの defVersions）: ページのタイプと中のアイテムの定義ごとの、そのデータを書いた定義の版。版 1 は書かない（無ければ版 1）。
// 読むときに古い版の物を migrate で今の版の形にし（版の移し替え）、定義より新しい版の物は読めない物にする。版を記すのは今の定義が書いたデータだけ（stampVersions）
import type { CoreCatalog } from "./core-catalog"
import { migrated, type Versioned } from "./def/migrate"

type PageVersions = Readonly<Record<string, number>>

// 版を合わせたページ: 今の版のページ page と、移し替えたか moved。定義より新しい版を持てば NEWER、migrate が投げたら FAILED
export const NEWER = "newer"
export const FAILED = "failed"
export type VersionsRead = { page: Readonly<Record<string, unknown>>; moved: boolean } | typeof NEWER | typeof FAILED

type Raw = Readonly<Record<string, unknown>>

const isRecord = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v)

// ページ raw の中のアイテム（形の子も、slide の形も）に、f を当てた並び（ページの土台の items・slide と、形の shapes を辿る）
function mapItems(raw: Raw, f: (item: Raw) => Raw): Raw {
  const walk = (list: unknown): unknown =>
    Array.isArray(list)
      ? list.map(i => {
          if (!isRecord(i)) return i
          const self = f(i)
          return Array.isArray(self.shapes) ? { ...self, shapes: walk(self.shapes) } : self
        })
      : list
  const out: Record<string, unknown> = { ...raw }
  for (const key of ["items", "slide"] as const) if (key in raw) out[key] = walk(raw[key])
  return out
}

// ページ raw の中のアイテムの定義の id（形の子と slide も）
function itemIdsIn(raw: Raw): Set<string> {
  const ids = new Set<string>()
  mapItems(raw, i => {
    if (typeof i.item === "string") ids.add(i.item)
    return i
  })
  return ids
}

// ページ raw が持つ物の定義（ページのタイプと、中のアイテムの定義。機能台帳に無い物は除く）
function defsIn(catalog: CoreCatalog, raw: Raw): (Versioned & { version: number })[] {
  const type = typeof raw.type === "string" ? catalog.pageTypes.get(raw.type) : undefined
  const items = [...itemIdsIn(raw)].flatMap(id => catalog.items.get(id) ?? [])
  return [...(type ? [type] : []), ...items].map(d => ({ ...d, version: d.version ?? 1 }))
}

// ページ raw の、定義 id の物を書いた版（無ければ版 1）
const versionIn = (raw: Raw, id: string): number => {
  const v = isRecord(raw.defVersions) ? raw.defVersions[id] : undefined
  return typeof v === "number" ? v : 1
}

// 今の定義が書いたページ page に記す版（版 2 以上の定義だけ。無ければ undefined で、フィールドを持たない）
function versionsOf(catalog: CoreCatalog, page: Raw): PageVersions | undefined {
  const entries = Object.entries(versionsUsed(catalog, [page])).filter(([, v]) => v > 1)
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

// 今の定義が書いたページ page に、今の版を記した物（記す物が変わらなければ同じ物）
export function stampVersions<P extends Raw>(catalog: CoreCatalog, page: P): P {
  const versions = versionsOf(catalog, page)
  const now = isRecord(page.defVersions) ? page.defVersions : undefined
  if (sameVersions(now, versions)) return page
  const { defVersions: _, ...rest } = page
  return (versions === undefined ? rest : { ...rest, defVersions: versions }) as unknown as P
}

const sameVersions = (a: Raw | undefined, b: PageVersions | undefined): boolean => {
  const ak = Object.keys(a ?? {})
  const bk = Object.keys(b ?? {})
  return ak.length === bk.length && ak.every(k => a?.[k] === b?.[k])
}

// ページ raw（形を確かめる前）が持つ、定義より新しい版の物の定義の id
export function newerIn(catalog: CoreCatalog, raw: Raw): string[] {
  return defsIn(catalog, raw)
    .filter(d => versionIn(raw, d.id) > d.version)
    .map(d => d.id)
}

// ページ raw（形を確かめる前）が持つ、定義より古い版の物の定義の id（版を移し替える物）
export function olderIn(catalog: CoreCatalog, raw: Raw): string[] {
  return defsIn(catalog, raw)
    .filter(d => versionIn(raw, d.id) < d.version)
    .map(d => d.id)
}

// ページ pages が持つ物の定義の、今の版（版 1 も入れる。送った時の版を持たせ、あとで今の版と比べる物に。変更提案郵便）
export function versionsUsed(catalog: CoreCatalog, pages: readonly object[]): Record<string, number> {
  const used: Record<string, number> = {}
  for (const page of pages) for (const d of defsIn(catalog, page as Raw)) used[d.id] = d.version
  return used
}

// ページ raw（形を確かめる前）が、今の定義と違う版の物を持つか（持たなければ、そのまま今の形で確かめてよい）
export function versionsDiffer(catalog: CoreCatalog, raw: Raw): boolean {
  return defsIn(catalog, raw).some(d => versionIn(raw, d.id) !== d.version)
}

// ページ raw（形を確かめる前）を今の定義の版に合わせた物: アイテムを先に、そのあとページのタイプの migrate を流し、今の版を記す
export function matchVersions(catalog: CoreCatalog, raw: Raw): VersionsRead {
  const defs = defsIn(catalog, raw)
  if (defs.some(d => versionIn(raw, d.id) > d.version)) return NEWER
  if (!defs.some(d => versionIn(raw, d.id) < d.version)) return { page: raw, moved: false }
  // migrate が投げた物（プラグインの関数の誤り）と、アイテムでない物を返した物は、移し替えられない
  let unfit = false
  try {
    const items = mapItems(raw, i => {
      const def = typeof i.item === "string" ? catalog.items.get(i.item) : undefined
      const from = def ? versionIn(raw, def.id) : 0
      if (!def || from >= (def.version ?? 1)) return i
      const moved = migrated(def, from, i)
      if (!isRecord(moved)) unfit = true
      return isRecord(moved) ? moved : i
    })
    if (unfit) return FAILED
    const type = typeof raw.type === "string" ? catalog.pageTypes.get(raw.type) : undefined
    const from = type ? versionIn(raw, type.id) : 0
    const page = type && from < (type.version ?? 1) ? migrated(type, from, items) : items
    if (!isRecord(page)) return FAILED
    return { page: stampVersions(catalog, page), moved: true }
  } catch {
    return FAILED
  }
}
