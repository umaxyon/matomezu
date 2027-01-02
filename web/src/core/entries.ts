// フォルダ（ブック・バインダを含む）の中身の並びを読む・変える計算（ここには、それだけを置く）: エントリ（ページ・バインダ・ブック・フォルダ）の在る所と、
// フォルダが持てる種類・ゴミ箱から消す・システムフォルダとバックヤードの行を足す。名前（重ならない名前にする・重なりを番号で直す）は core/entry-titles.ts。
// エントリを置く・動かす・ゴミ箱に入れる・戻すのは base（plugins/base/library/moves.ts など）で、持てる種類か・在る所は、ここの関数を、名前の空け方は entry-titles.ts の関数を呼ぶ。
// プラグインは、並びを直に組み直さず、base の関数を通す

import type { CoreCatalog } from "./core-catalog"
import type { HiddenPageWanted } from "./def/action"
import {
  type AnyEntryRef,
  type BackyardEntry,
  backyardIdOf,
  containedRefsOf,
  type Folder,
  type Folders,
  HOME_ID,
  isOpenRole,
  type Library,
  libraryReferencesOf,
  type PageMeta,
  type WorkKey,
} from "./folders"
import {
  bookIdOf,
  compareSystemFolders,
  foldersOver,
  inTrash,
  pinnedCount,
  systemFolderIndex,
  systemFolderOf,
  systemFoldersInOrder,
} from "./folders-tree"

export type EntryKind = AnyEntryRef["kind"]

// エントリ entry を入れているフォルダと、その並びの中のエントリ（どこにも入っていなければ undefined。書庫ホームも）
export function placeOf(folders: Folders, entry: string): { holder: Folder; ref: AnyEntryRef } | undefined {
  const holder = foldersOver(folders, entry)[0]
  const ref = holder && libraryReferencesOf(holder).find(r => r.id === entry)
  return holder && ref ? { holder, ref } : undefined
}

// エントリ entry が、フォルダ over そのものか、その中（何段下でも）に在るか
export const isWithin = (folders: Folders, entry: string, over: string): boolean =>
  entry === over || foldersOver(folders, entry).some(f => f.id === over)

// フォルダ holder が、種類 kind のエントリを持てるか: 書庫ホーム・ゴミ箱・フォルダは 4 つとも、バックヤードはブック、ブックはページとバインダ、バインダはページ
export function canHold(holder: Folder, kind: EntryKind): boolean {
  if (isOpenRole(holder.folderRole)) return true
  if (holder.folderRole === "backyard") return kind === "book"
  return kind === "page" || (kind === "binder" && holder.folderRole === "book")
}

// エントリ entry が、バックヤードかその中に在るか
export const inBackyard = (folders: Folders, entry: string): boolean =>
  folders[entry]?.folderRole === "backyard" || foldersOver(folders, entry).some(f => f.folderRole === "backyard")

// ブックがバックヤードに直に無いときの、バックヤードのエントリの値（useBackyardEntry・base の backyardEntryIn の答え）
export const NO_BACKYARD_ENTRY = "none"

// ブック book がバックヤードに直に在るなら、そのバックヤードの印と、並びのエントリの workKey（無ければ undefined）
export function backyardEntryOf(folders: Folders, book: string): BackyardEntry | undefined {
  let entries = backyardEntries.get(folders)
  if (!entries) {
    entries = new Map()
    for (const f of Object.values(folders)) {
      if (f.folderRole !== "backyard") continue
      for (const ref of f.lineup)
        if (!entries.has(ref.id)) entries.set(ref.id, { backyard: f.backyard, workKey: ref.workKey })
    }
    backyardEntries.set(folders, entries)
  }
  return entries.get(book)
}
// フォルダの表 → 中のバックヤードに直に在るブックの id → そのエントリ（同じ表では、組んだ物を覚えて使う）
const backyardEntries = new WeakMap<Folders, Map<string, BackyardEntry>>()

// 動かせない訳: エントリが無い（no-entry）・先のフォルダが無い（no-folder）・先が自分かその中（into-itself）・先のフォルダが持てない種類（kind）・
// index が末尾より先（past-end）・動かしても同じ場所（same-place）・動かす物か先が、ゴミ箱かその中（in-trash。ゴミ箱へは入れる・戻すでだけ出入りする）・
// 動かす物か先が、バックヤードかその中（in-backyard。書庫の口では、バックヤードに出し入れしない）
export type MoveRefusal =
  | "no-entry"
  | "no-folder"
  | "into-itself"
  | "kind"
  | "past-end"
  | "same-place"
  | "in-trash"
  | "in-backyard"

// 書庫 library の、フォルダ puts を置き換えた（無ければ足した）書庫
const withFolders = (library: Library, puts: Readonly<Record<string, Folder>>): Library => ({
  pages: library.pages,
  folders: { ...library.folders, ...puts },
})

// 書庫 library のブック book の中の（バインダの中も）、タイプが wanted.type で、wanted.fields のどのフィールドも同じ値のページ（隠しページも。
// 文脈の hiddenPageIn と、隠しページにする・戻すアクションが許可スコープで名乗るページを解くのが、どちらもこれで当てる）
export const pagesWantedIn = (library: Library, book: string, { type, fields = {} }: HiddenPageWanted): PageMeta[] =>
  Object.values(library.pages).filter(
    p =>
      p.type === type &&
      bookIdOf(library.folders, p.id) === book &&
      Object.entries(fields).every(([k, v]) => (p as Readonly<Record<string, unknown>>)[k] === v),
  )

// 書庫 library のバックヤード（印 backyard）の中の、workKey が key のブックの id（無ければ undefined）。持ち主は、中のブックを名前でなくこれで引く
export function backyardBookOf(library: Pick<Library, "folders">, backyard: string, key: WorkKey): string | undefined {
  const row = library.folders[backyardIdOf(backyard)]
  if (row?.folderRole !== "backyard") return undefined
  let books = backyardBooks.get(row)
  if (!books) {
    books = new Map()
    for (const r of row.lineup) {
      const at = r.workKey && workKeyText(r.workKey)
      if (at !== undefined && !books.has(at)) books.set(at, r.id)
    }
    backyardBooks.set(row, books)
  }
  return books.get(workKeyText(key))
}
// バックヤードの行 → 中のブックの workKey（workKeyText）→ ブックの id（同じ行では、組んだ物を覚えて使う）
const backyardBooks = new WeakMap<Folder, Map<string, string>>()
const workKeyText = (key: WorkKey): string => JSON.stringify([key.subject, key.id])

// レコード key の物として、AI に見せると名乗ったバックヤード（aiShown）に在るブック: バックヤードの印 backyard、ブックの id book、中のページの数 pages（バインダの中も）。
// 機能台帳 catalog のバックヤードの順。read_records の全文に添える
export function aiBackyardBooksOf(
  catalog: CoreCatalog,
  library: Pick<Library, "folders">,
  key: WorkKey,
): readonly { backyard: string; book: string; pages: number }[] {
  return [...catalog.backyards.values()].flatMap(def => {
    if (!def.aiShown) return []
    const book = backyardBookOf(library, def.id, key)
    return book === undefined ? [] : [{ backyard: def.id, book, pages: rowsWithin(library.folders, book).pages.length }]
  })
}

// エントリ entry と、その中の物（何段下でも）の、ページの行の id とフォルダの行の id（表に無い物の id も）
export function rowsWithin(folders: Folders, entry: string): { pages: string[]; folders: string[] } {
  const out = { pages: [] as string[], folders: [] as string[] }
  const passed = new Set<string>()
  const walk = (id: string) => {
    if (passed.has(id)) return
    passed.add(id)
    out.folders.push(id)
    const folder = folders[id]
    for (const r of folder ? containedRefsOf(folder) : []) {
      if (r.kind === "page") out.pages.push(r.id)
      else walk(r.id)
    }
  }
  walk(entry)
  return out
}

// エントリ entry を、入れているフォルダの並びから外し、その行と中の物の行を書庫から消した書庫（エントリがどこにも入っていなければ、その訳 no-entry）
export function removedEntry(library: Library, entry: string): Library | MoveRefusal {
  const place = placeOf(library.folders, entry)
  if (!place) return "no-entry"
  const { holder, ref } = place
  const under = ref.kind === "page" ? { pages: [entry], folders: [] } : rowsWithin(library.folders, entry)
  const pages = new Set(under.pages)
  const gone = new Set(under.folders)
  const emptied = { ...holder, lineup: holder.lineup.filter(r => r.id !== entry) } as Folder
  const folders = Object.fromEntries(
    Object.entries(library.folders).flatMap(([id, f]): [string, Folder][] =>
      gone.has(id) ? [] : [[id, id === holder.id ? emptied : f]],
    ),
  )
  return {
    pages:
      pages.size === 0
        ? library.pages
        : Object.fromEntries(Object.entries(library.pages).filter(([p]) => !pages.has(p))),
    folders,
  }
}

// 書庫が was から now に変わる間に、ゴミ箱に入った物（trashed）と、ゴミ箱から出た物（restored）の id。ゴミ箱の中の物ごと出入りした、中の物も入る。
// now に在る物だけを見る（消えた物は入らない）
export function binnedBetween(was: Library, now: Library): { trashed: string[]; restored: string[] } {
  // 置き場所を決めるのはフォルダの表だけなので、表が同じなら出入りは無い
  if (was.folders === now.folders) return { trashed: [], restored: [] }
  const ids = [...Object.keys(now.pages), ...Object.keys(now.folders)]
  const here = (l: Library, id: string) => id in l.pages || id in l.folders
  return {
    trashed: ids.filter(id => inTrash(now.folders, id) && here(was, id) && !inTrash(was.folders, id)),
    restored: ids.filter(id => !inTrash(now.folders, id) && inTrash(was.folders, id)),
  }
}

// 断りの種類: バックヤードの中のブックの名前を変える・消す、中と外の間で物を動かす・持ち主でないプラグインがバックヤードにブックを作る（土台が断るので、名前空間は付かない）
export const IN_BACKYARD = "in-backyard"

// 書庫 library に足りないシステムフォルダの印（機能台帳 catalog に定義が在り、ゴミ箱の外に行が無い物。印の順）
function missingSystemFolders(library: Library, catalog: CoreCatalog): string[] {
  const outside = new Set(
    Object.values(library.folders).flatMap(f => {
      const mark = systemFolderOf(f)
      return mark === undefined || inTrash(library.folders, f.id) ? [] : [mark]
    }),
  )
  return [...catalog.systemFolders.keys()].filter(mark => !outside.has(mark)).sort()
}

// 書庫 library に、足りないシステムフォルダ（missingSystemFolders）の空の行を、書庫ホームの先頭（決めた順の所）に足した書庫と、足した行の id と印（足した順。純粋）。
// 行の id は newId で振る。振った id が書庫に在れば null。書庫ホームが無ければ何も足さない。名前の重なりは直さない（withFreeTitles）
export function withSystemFolders(
  library: Library,
  catalog: CoreCatalog,
  newId: () => string,
): { next: Library; added: { id: string; systemFolder: string }[] } | null {
  let next = library
  const added: { id: string; systemFolder: string }[] = []
  for (const mark of missingSystemFolders(library, catalog)) {
    const home = next.folders[HOME_ID]
    if (!home) break
    const id = newId()
    if (id in next.folders || id in next.pages) return null
    const at = systemFolderIndex(next.folders, mark, catalog.systemFolders)
    const row = { folderRole: "folder", id, systemFolder: mark, lineup: [] } as unknown as Folder
    const lineup = [...home.lineup.slice(0, at), { kind: "folder" as const, id }, ...home.lineup.slice(at)]
    next = { pages: next.pages, folders: { ...next.folders, [id]: row, [HOME_ID]: { ...home, lineup } as Folder } }
    added.push({ id, systemFolder: mark })
  }
  return { next, added }
}

// 書庫 library の、書庫ホームの先頭のシステムフォルダを、決めた順（compareSystemFolders）に並べ直した書庫（ほかのエントリと中身は変えない。順どおりなら library のまま。純粋）
export function withSystemFoldersSorted(library: Library, { systemFolders }: CoreCatalog): Library {
  const { folders } = library
  const home = folders[HOME_ID]
  if (!home || systemFoldersInOrder(folders, systemFolders)) return library
  const pinned = pinnedCount(folders)
  const markOf = (r: { id: string }) => systemFolderOf(folders[r.id]) ?? ""
  const sorted = home.lineup.slice(0, pinned).sort((a, b) => compareSystemFolders(systemFolders, markOf(a), markOf(b)))
  return withFolders(library, { [HOME_ID]: { ...home, lineup: [...sorted, ...home.lineup.slice(pinned)] } as Folder })
}

// 書庫 library に、機能台帳 catalog に定義が在って行が無いバックヤードの、空の行を足した書庫（印の順。行の id は backyardIdOf。純粋）。
// その id の行がバックヤードでない物として在れば、足さない（木の決まりが破れて見える）
export function withBackyards(library: Library, catalog: CoreCatalog): Library {
  const rows: Record<string, Folder> = {}
  for (const mark of [...catalog.backyards.keys()].sort()) {
    const id = backyardIdOf(mark)
    if (id in library.folders || id in library.pages) continue
    rows[id] = { folderRole: "backyard", id, backyard: mark, lineup: [] }
  }
  return Object.keys(rows).length === 0 ? library : withFolders(library, rows)
}
