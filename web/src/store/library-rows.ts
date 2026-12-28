// 最後に読んだ書庫の行と、それを今の機能台帳で読んだ書庫。常駐から届いた行を置き（put）、読む（load）。
// インスタンスごとに 1 つ作る（createMatomezuInstance）。組み直しで差し替わる機能台帳は、呼ぶたびに getter から読む

import { readLibrary } from "../core/book-read"
import type { CoreCatalog } from "../core/core-catalog"
import { homeOver } from "../core/folders"
import { recordsOf } from "../core/folders-books"
import { outsideUnreadable, rawBooksOf } from "../core/folders-unreadable"
import type { StoreOptions } from "./options"
import type { LibraryLoaded, LibraryRows } from "./state"

// 行 a と b が、同じ値の同じ並びか（中身は比べない）
const sameRows = (a: LibraryRows, b: LibraryRows): boolean =>
  a.unreadableBooks === b.unreadableBooks && sameItems(a.pages, b.pages) && sameItems(a.folders, b.folders)
const sameItems = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a === b || (a.length === b.length && a.every((v, i) => v === b[i]))

export interface LibraryRowsHeld {
  put(next: LibraryRows): void // 常駐から届いた行を置く
  load(): LibraryLoaded // 置いてある行を、今の機能台帳で読む
}

export function createLibraryRows(deps: {
  catalog: () => CoreCatalog
  options: Pick<StoreOptions, "saved" | "books">
}): LibraryRowsHeld {
  // 最後に読んだ行（作ったときは残した行と books の行。知らせを受けたら、その行）。機能台帳を組み直したら読み直す
  let rows = startRows(deps.options)
  // 行 rows を今の機能台帳で読んだ書庫（窓の書庫の表は、起動・知らせ・組み直しのどれも、常駐のエンジンと同じ readLibrary で読む）と、読めない物のフォルダの直下の物
  // 常駐が読めないと決めたブックは判じない。読めないブックは、その warning と、ほかを画面が判じて読めなかった物の和
  // 行も機能台帳も前に読んだときと同じなら、読み直さずに前に読んだ物を返す（知らせの多くは、ページとフォルダの行を変えない）
  let loaded: { rows: LibraryRows; catalog: CoreCatalog; library: LibraryLoaded } | undefined
  const load = (): LibraryLoaded => {
    const catalog = deps.catalog()
    if (loaded && loaded.catalog === catalog && sameRows(loaded.rows, rows)) return loaded.library
    const library = readRows(catalog)
    loaded = { rows, catalog, library }
    return library
  }
  const readRows = (catalog: CoreCatalog): LibraryLoaded => {
    const host = rows.unreadableBooks ?? []
    const read = readLibrary(catalog, rows.pages, rows.folders, {
      window: true,
      unreadable: new Set(host.map(w => w.params.book ?? "")),
      metaRows: true,
    })
    return {
      library: read.library,
      warnings: [...host, ...read.warnings],
      partial: read.partial,
      catalogHidden: read.catalogHidden,
      unreadableFolder: outsideUnreadable(rows.pages, rows.folders).unreadable,
    }
  }
  return {
    put: next => {
      rows = next
    },
    load,
  }
}

// 作ったときに読む行: 残した行 saved と、books を分けた行（core/folders-books.ts の recordsOf）。
// 書庫ホームの行が無ければ（ホストの無い窓とテスト。常駐の置き場所はいつも持つ）、どのフォルダ（ゴミ箱も）にも持たれていないブックを並べた書庫ホームの行を足す
function startRows(options: Pick<StoreOptions, "saved" | "books">): LibraryRows {
  const made = (options.books ?? []).map(recordsOf)
  const pages = [...(options.saved?.pages ?? []), ...made.flatMap(r => r.pages)]
  const folders = [...(options.saved?.folders ?? []), ...made.flatMap(r => r.folders)]
  const told = options.saved?.unreadableBooks
  const unreadableBooks = told ? { unreadableBooks: told } : {}
  const roleOf = (f: unknown) => (f as { folderRole?: unknown } | null)?.folderRole
  if (folders.some(f => roleOf(f) === "home")) return { pages, folders, ...unreadableBooks }
  const held = new Set(
    folders.flatMap(f => {
      const lineup = (f as { lineup?: unknown } | null)?.lineup
      return Array.isArray(lineup) ? lineup.map(r => (r as { id?: unknown } | null)?.id) : []
    }),
  )
  const books = rawBooksOf(pages, folders).flatMap(b => {
    const id = (b as { id?: unknown } | null)?.id
    return typeof id === "string" && !held.has(id) ? [{ id }] : []
  })
  return { pages, folders: [...folders, homeOver(books)], ...unreadableBooks }
}
