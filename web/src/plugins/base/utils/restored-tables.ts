// ページとフォルダの表を、行ごとの置き直す値（core/patch.ts の Patch）で確かめて置き直す: ほかの変更とぶつかれば断り、行った後にエントリとその中身の食い違いを落とす

import type { Declined } from "../../../core/def/action"
import {
  type AnyEntryRef,
  type Folder,
  type Folders,
  isOpenRole,
  type Library,
  type PageRef,
} from "../../../core/folders"
import { patched, type RowPatches } from "../../../core/folders-restore"
import { CLASH, type Patch, toPutBack } from "../../../core/patch"
import { sameData } from "../../../core/same"

// 並び lineup の、has が在ると答えたエントリだけの並び（全部在れば lineup のまま）
function there<R extends AnyEntryRef>(lineup: readonly R[], has: (r: R) => boolean): readonly R[] {
  const kept = lineup.filter(has)
  return kept.length === lineup.length ? lineup : kept
}

// 表 table の行ごとに、置き直す値を今の行で確かめた、置き直す所だけの値（core/patch.ts の toPutBack）。どれかの行がぶつかれば CLASH
function toPutBackRows(
  table: Readonly<Record<string, unknown>>,
  patches: Readonly<Record<string, Patch>>,
): Record<string, Patch> | typeof CLASH {
  const out: Record<string, Patch> = {}
  for (const [id, p] of Object.entries(patches)) {
    const r = toPutBack(table[id], p)
    if (r === CLASH) return CLASH
    if (r) out[id] = r
  }
  return out
}

// 表 tables に、ページとフォルダごとの置き直す値 patches を行った表（中身が何も変わらなければ tables のまま）。置き直すのは、反対側の値のままの所だけ
// （もう置き直す側の値の所は飛ばす）。どちらの値でもない所が 1 つでも在れば CLASH（ほかの変更とぶつかった。上から置くと、その変更を消す）。
// 無かった行を丸ごと置く値は、今 同じ中身の行が在れば済んでいるとして飛ばし、違う中身の行が在れば CLASH。置き直した並びのエントリが、ほかの並びにも在れば PLACED_TWICE。
// ページとフォルダは別々に置き直すので、行った後に、エントリとその中身が食い違う所を落とす: 中身が表に無いエントリは並びから外し、
// どのフォルダ（ブックを含む）の並びからもたどれないページとバインダは表から外す。落とすのは patches の挙げた行の中だけで、ほかの行に及ぶなら TOUCHES_OTHERS
const PLACED_TWICE = "placed-twice"
const TOUCHES_OTHERS = "touches-others"
export type NotRestored = typeof CLASH | typeof PLACED_TWICE | typeof TOUCHES_OTHERS
export const isNotRestored = (v: Library | NotRestored): v is NotRestored => typeof v === "string"
export function restoredTables(tables: Library, patches: RowPatches): Library | NotRestored {
  const pagesBack = toPutBackRows(tables.pages, patches.pages)
  const foldersBack = toPutBackRows(tables.folders, patches.folders)
  if (pagesBack === CLASH || foldersBack === CLASH) return CLASH
  const pages = patched(tables.pages, pagesBack)
  const folders = patched(tables.folders, foldersBack)
  if (pages === tables.pages && folders === tables.folders) return tables
  if (placedTwice(folders, Object.keys(foldersBack))) return PLACED_TWICE
  // 書庫ホーム・フォルダ・ブックからたどれるエントリだけを残す（中身の無いエントリは、並びから外す）
  const kept: Record<string, Folder> = {}
  const reached = new Set<string>()
  const hasPage = (r: AnyEntryRef) => r.kind === "page" && pages[r.id] !== undefined
  const hasBinder = (r: AnyEntryRef) => r.kind === "binder" && folders[r.id]?.folderRole === "binder"
  // 残すエントリ r の中身をたどる: ページはたどれた物にし、バインダは、表に在るページだけの並びにして残す
  const reach = (r: AnyEntryRef) => {
    if (r.kind === "page") reached.add(r.id)
    const binder = r.kind === "binder" ? folders[r.id] : undefined
    if (binder?.folderRole !== "binder" || !Array.isArray(binder.lineup)) return
    const inner = there<PageRef>(binder.lineup, hasPage)
    // バインダ背景のページも、バインダからたどれる物にする（表に無ければ、バインダから外す）
    const background = binder.background && hasPage(binder.background) ? binder.background : undefined
    const { background: _background, ...rest } = binder
    const shaped = background === binder.background ? binder : rest
    kept[binder.id] = inner === binder.lineup ? shaped : { ...shaped, lineup: inner }
    for (const p of inner) reached.add(p.id)
    if (background) reached.add(background.id)
  }
  for (const folder of Object.values(folders)) {
    if (folder.folderRole === "binder" || !Array.isArray(folder.lineup)) continue
    const outside = isOpenRole(folder.folderRole)
    // バックヤードはブックだけを持つ。ブックの参照エントリは中身を持たないので、そのまま残す（指す先が無ければ、書庫を整えるときに外す。core/references.ts）
    const backyard = folder.folderRole === "backyard"
    const book = folder.folderRole === "book"
    const lineup = there<AnyEntryRef>(
      folder.lineup as readonly AnyEntryRef[],
      r =>
        (book && (r as { kind: string }).kind === "reference") ||
        hasPage(r) ||
        hasBinder(r) ||
        (backyard && r.kind === "book") ||
        (outside && (r.kind === "book" || (r.kind === "folder" && folders[r.id]?.folderRole === "folder"))),
    )
    kept[folder.id] = lineup === folder.lineup ? folder : ({ ...folder, lineup } as Folder)
    lineup.forEach(reach)
  }
  const sameFolders =
    Object.keys(kept).length === Object.keys(folders).length &&
    Object.entries(kept).every(([id, f]) => folders[id] === f)
  const left = Object.entries(pages).filter(([id]) => reached.has(id))
  const next = {
    pages: left.length === Object.keys(pages).length ? pages : Object.fromEntries(left),
    folders: sameFolders ? folders : kept,
  }
  // 落とすのが、置き直す値の挙げていない行（ほかの変更が動かした先の並びなど）に及ぶなら、ぶつかった
  if (touchesOthers(pages, next.pages, patches.pages) || touchesOthers(folders, next.folders, patches.folders))
    return TOUCHES_OTHERS
  return sameRows(tables.pages, next.pages) && sameRows(tables.folders, next.folders) ? tables : next
}

// 置き直せない訳 why（restoredTables の答え）の、AI に見せる断り
export function notRestoredDeclined(why: NotRestored): Declined {
  switch (why) {
    case CLASH:
      return { declined: "another change has changed what this step changed since, so it is not put back" }
    case PLACED_TWICE:
      return {
        declined: "another change has put an entry this step puts back in another place since, so it is not put back",
      }
    case TOUCHES_OTHERS:
      return { declined: "putting it back would also change entries this step did not change, so it is not put back" }
  }
}

// フォルダ touched の並びのエントリのどれかが、表 folders のほかのフォルダの並びにも在るか（置き直した並びが、ほかの変更が動かした先と同じエントリを持つ）
function placedTwice(folders: Folders, touched: readonly string[]): boolean {
  const lineupOf = (id: string) => {
    const lineup = folders[id]?.lineup
    return Array.isArray(lineup) ? lineup : []
  }
  const ids = new Set(touched.flatMap(id => lineupOf(id).map(r => r.id)))
  const seen = new Set<string>()
  for (const id of Object.keys(folders))
    for (const r of lineupOf(id)) {
      if (!ids.has(r.id)) continue
      if (seen.has(r.id)) return true
      seen.add(r.id)
    }
  return false
}

// 表 was から now へ変わった行に、置き直す値 patches の挙げていない行が在るか
const touchesOthers = (
  was: Readonly<Record<string, unknown>>,
  now: Readonly<Record<string, unknown>>,
  patches: Readonly<Record<string, Patch>>,
) => Object.keys(was).some(id => was[id] !== now[id] && !(id in patches))

// 表 was と now が、同じ id の行を、同じ中身で持つか
function sameRows(was: Readonly<Record<string, unknown>>, now: Readonly<Record<string, unknown>>): boolean {
  if (was === now) return true
  const ids = Object.keys(now)
  return ids.length === Object.keys(was).length && ids.every(id => was[id] === now[id] || sameData(was[id], now[id]))
}
