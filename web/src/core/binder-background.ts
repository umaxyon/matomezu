// バインダ背景のページ（バインダ背景を持つタイプのバインダが、並びの外に持つ同じタイプのページ 1 枚）を、無いバインダに足す。
// 無いバインダに足すのは core だけ: アクションの run の後（perform）と、書庫を整えるとき（settleLibrary）。アクションは、バインダの複製で写す物のほかはバインダ背景のページを作らない

import type { CoreCatalog } from "./core-catalog"
import { hasBinderBackground } from "./def/page-type"
import { type BinderFolder, type Folder, isHiddenPage, type Library, type PageRow } from "./folders"
import { idInText } from "./id-in-text"
import type { AnyPage, BinderEntry, StageLineup } from "./schema/book"

// 入れるタイプ pageType のバインダの、空のバインダ背景のページ（名前は無く、紙と向きは中の先頭のページ、空ならタイプの既定）
function emptyBackground(
  catalog: CoreCatalog,
  pageType: string,
  first: { paper: string; orientation: AnyPage["orientation"] } | undefined,
  id: string,
): AnyPage | undefined {
  const type = catalog.pageTypes.get(pageType)
  if (!hasBinderBackground(type) || !type) return undefined
  const paper = first ?? { paper: type.paper.default, orientation: type.paper.orientation }
  return { kind: "page", id, type: pageType, title: "", paper: paper.paper, orientation: paper.orientation } as AnyPage
}

// バインダ binder がバインダ背景のページを持たないのに、そのタイプがバインダ背景を持つか
const lacksBackground = (catalog: CoreCatalog, binder: { pageType: string; background?: unknown }): boolean =>
  binder.background === undefined && hasBinderBackground(catalog.pageTypes.get(binder.pageType))

type Paper = Pick<AnyPage, "paper" | "orientation">

// バインダ背景のページ page を、並びの先頭のページ first の紙と向きにそろえた物（そろっている・並びが空なら page のまま）
const alignedTo = <P extends Paper>(page: P, first: Paper | undefined): P =>
  first && (page.paper !== first.paper || page.orientation !== first.orientation)
    ? { ...page, paper: first.paper, orientation: first.orientation }
    : page

// ブック（かブックの外のバインダの並び）book の、バインダ背景のページを持たないバインダに空のバインダ背景のページを足し、
// 持つバインダのバインダ背景のページの紙と向きを並びにそろえた物（変える物が無ければ book のまま）
export function withBinderBackgrounds<B extends StageLineup>(catalog: CoreCatalog, book: B, newId: () => string): B {
  let changed = false
  const lineup = book.lineup.map(e => {
    if (e.kind !== "binder") return e
    const now =
      e.background ??
      (lacksBackground(catalog, e) ? emptyBackground(catalog, e.pageType, e.lineup[0], newId()) : undefined)
    if (!now) return e
    const background = alignedTo(now, e.lineup[0])
    if (background === e.background) return e
    changed = true
    return { ...e, background } satisfies BinderEntry
  })
  return changed ? { ...book, lineup } : book
}

// 書庫 library の、バインダ背景のページを持たないバインダの行に空のバインダ背景のページの行を足し、
// 持つバインダのバインダ背景のページの行の紙と向きを並びにそろえた書庫（変える物が無ければ library のまま）
export function libraryWithBinderBackgrounds(catalog: CoreCatalog, library: Library, newId: () => string): Library {
  let pages: Record<string, PageRow> | undefined
  let folders: Record<string, Folder> | undefined
  for (const f of Object.values(library.folders)) {
    if (f.folderRole !== "binder") continue
    const first = f.lineup[0] ? library.pages[f.lineup[0].id] : undefined
    const had = f.background ? library.pages[f.background.id] : undefined
    const now = had ?? (lacksBackground(catalog, f) ? emptyBackground(catalog, f.pageType, first, newId()) : undefined)
    if (!now) continue
    const background = alignedTo(now, first)
    if (background === had) continue
    pages ??= { ...library.pages }
    pages[background.id] = background
    if (!had) {
      folders ??= { ...library.folders }
      folders[f.id] = { ...(f satisfies BinderFolder), background: { kind: "page", id: background.id } }
    }
  }
  return pages ? { pages, folders: folders ?? library.folders } : library
}

// フォルダの並び folders のどれかのバインダの、バインダ背景のページが id か
export const isBinderBackgroundAmong = (folders: readonly Folder[], id: string): boolean =>
  folders.some(f => f.folderRole === "binder" && f.background?.id === id)

// 書庫 library で、ページ id がバインダ背景のページか
export const isBinderBackgroundIn = (library: Library, id: string): boolean =>
  isBinderBackgroundAmong(Object.values(library.folders), id)

// 物の表の、バインダ背景の決まりを見るための形: バインダの id → そのバインダ背景のページの id、並びに入っているか参照エントリが指す物の id、隠しページの id
interface Held {
  backgrounds: ReadonlyMap<string, string>
  listed: ReadonlySet<string>
  hidden: (id: string) => boolean
  has: (id: string) => boolean
}

function heldInLibrary(library: Library): Held {
  const backgrounds = new Map<string, string>()
  const listed = new Set<string>()
  for (const f of Object.values(library.folders)) {
    if (f.folderRole === "binder" && f.background) backgrounds.set(f.id, f.background.id)
    for (const r of f.lineup as readonly { id: string; of?: { id: string } }[]) {
      listed.add(r.id)
      if (r.of) listed.add(r.of.id)
    }
  }
  return {
    backgrounds,
    listed,
    hidden: id => isHiddenPage(library.pages[id]),
    has: id => library.pages[id] !== undefined,
  }
}

function heldInLineup(book: StageLineup): Held {
  const backgrounds = new Map<string, string>()
  const listed = new Set<string>()
  const pages = new Map<string, AnyPage>()
  for (const e of book.lineup) {
    listed.add(e.id)
    if (e.kind === "reference") listed.add(e.of.id)
    if (e.kind === "page") pages.set(e.id, e)
    if (e.kind !== "binder") continue
    for (const p of e.lineup) {
      listed.add(p.id)
      pages.set(p.id, p)
    }
    if (e.background) {
      backgrounds.set(e.id, e.background.id)
      pages.set(e.background.id, e.background)
    }
  }
  return { backgrounds, listed, hidden: id => isHiddenPage(pages.get(id)), has: id => pages.has(id) }
}

// アクションが物の表を was から next に変えたときの、バインダ背景の決まりの断りの文（守れば undefined）: バインダ背景のページは、持つバインダから離れない
// （ひとりで消す・動かす・ほかのバインダへ移すのは断る。バインダごと消すのはよい）。どの並びにも入らず、参照エントリに指されず、隠しページにならない
export function binderBackgroundDeclined(
  target: "book" | "library",
  was: StageLineup | Library,
  next: StageLineup | Library,
): string | undefined {
  const [before, after] =
    target === "library"
      ? [heldInLibrary(was as Library), heldInLibrary(next as Library)]
      : [heldInLineup(was as StageLineup), heldInLineup(next as StageLineup)]
  for (const [binder, page] of before.backgrounds) {
    const now = after.backgrounds.get(binder)
    if (now === page) continue
    // バインダごと無くなったなら、バインダ背景のページも一緒に無くなる
    if (now === undefined && !after.has(page)) continue
    return `${idInText(page)} is the binder background of binder ${idInText(binder)}, and it stays with that binder`
  }
  for (const page of after.backgrounds.values()) {
    if (after.listed.has(page))
      return `${idInText(page)} is a binder background, so no lineup holds it and no reference points at it`
    if (after.hidden(page)) return `${idInText(page)} is a binder background, so it cannot be hidden`
  }
  return undefined
}
