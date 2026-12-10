// バインダ背景のページ（バインダ背景を持つタイプのバインダが、並びの外に持つ同じタイプのページ 1 枚）を、無いバインダに足す。
// 足すのは core だけ: アクションの run の後（perform）と、書庫を整えるとき（settleLibrary）。アクションはバインダ背景のページを作らない

import type { CoreCatalog } from "./core-catalog"
import { hasBinderBackground } from "./def/page-type"
import type { BinderFolder, Folder, Library, PageRow } from "./folders"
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
