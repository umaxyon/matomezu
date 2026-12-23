// レコードが対象のアクションが、書庫から読むだけの物（定義の readsLibrary が答えた物）を、ctx.library に渡す形にする

import type { CoreCatalog } from "./core-catalog"
import type { LibraryRead } from "./def/action"
import { containedRefsOf, type Folder, type Library, type PageRow, pageMetaRowOf } from "./folders"
import { foldersOver, NO_OUTERMOST, outermostOf } from "./folders-tree"
import { libraryWithoutHiddenOf } from "./hidden-library"

// アクション id が引数 args で書庫から読む物（readsLibrary を書いていないか、引数が形に合わなければ undefined）
export function libraryReadOf(catalog: CoreCatalog, id: string, args: unknown): LibraryRead | undefined {
  const action = catalog.actions.get(id)
  if (!action?.readsLibrary) return undefined
  const parsed = action.args.safeParse(args)
  if (!parsed.success) return undefined
  return (action.readsLibrary as (args: unknown, catalog: CoreCatalog) => LibraryRead)(parsed.data, catalog)
}

// 読む物 id の、まとめて読む物（ブックの中の物ならそのブック、ブックの外のバインダの中のページならそのバインダ。ほかは id のまま）
export function entryToRead(library: Library, id: string): string {
  const outermost = outermostOf(library, id)
  return outermost === NO_OUTERMOST ? id : outermost.id
}

// read が中身を読む物の id（ページメタだけを読むなら空）
export const contentsRead = (read: LibraryRead): readonly string[] =>
  read === "meta" ? [] : "withContents" in read ? read.withContents : read

// 書庫 library のうち、read が答えた物だけの書庫。"meta" なら、窓と常駐で同じ物が見えるように、持っている中身も落とす
export function libraryRead(library: Library, read: LibraryRead): Library {
  if (read === "meta") {
    const { pages, folders } = libraryWithoutHiddenOf(library)
    return { pages: Object.fromEntries(Object.entries(pages).map(([id, row]) => [id, pageMetaRowOf(row)])), folders }
  }
  if ("withContents" in read) {
    const names = libraryRead(library, "meta")
    const held = libraryRead(library, read.withContents)
    // 隠しページは、中身を読む物の中に在っても渡さない
    const shown = Object.entries(held.pages).filter(([id]) => id in names.pages)
    return { pages: { ...names.pages, ...Object.fromEntries(shown) }, folders: names.folders }
  }
  const pages: Record<string, PageRow> = {}
  const folders: Record<string, Folder> = {}
  const add = (id: string) => {
    const page = library.pages[id]
    if (page) pages[id] = page
    const folder = library.folders[id]
    if (!folder || folders[id]) return
    folders[id] = folder
    if (folder.folderRole === "book" || folder.folderRole === "binder")
      for (const ref of containedRefsOf(folder)) if (ref.kind !== "reference") add(ref.id)
  }
  for (const id of read) {
    add(entryToRead(library, id))
    for (const over of foldersOver(library.folders, id)) folders[over.id] ??= over
  }
  return { pages, folders }
}
