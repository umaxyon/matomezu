// エントリの名前: 名前を引く決まり（Naming）・行とエントリの名前・同じ所の名前と重ならない名前・名前の重なりと、それを番号で直す計算。
// エントリの在る所と並びは core/entries.ts の物を読む（読む向きは、ここから entries.ts への一方向）

import type { CoreCatalog } from "./core-catalog"
import { type EntryKind, placeOf } from "./entries"
import {
  type AnyEntryRef,
  type Folder,
  isUnreadableRole,
  type Library,
  libraryReferencesOf,
  type PageRow,
} from "./folders"
import { systemFolderOf } from "./folders-tree"
import { type Lang, translate } from "./i18n/i18n"
import { langOf, type Settings } from "./settings"

// 断りの種類: 同じフォルダの中に、同じ名前の物が在る（土台が断るので、プラグインの id の名前空間は付かない）
export const TITLE_TAKEN = "title-taken"

// 名前を引く決まり: 機能台帳と、名前を引く言語（システムフォルダの名前は、定義の文言をこの言語で引く）
export interface Naming {
  catalog: CoreCatalog
  lang: Lang
}
// 言語 lang で名前を引く決まり（AI に見せる名前は英語 "en"）
export const namingIn = (catalog: CoreCatalog, lang: Lang): Naming => ({ catalog, lang })
// 利用者の設定 settings の言語で名前を引く決まり（言語を選んでいない・使えなければ英語）。画面も常駐も、名前の決まりはこれで引く
export const namingOf = (catalog: CoreCatalog, settings: Settings): Naming =>
  namingIn(catalog, langOf(catalog, settings, "en"))

// 名前が無いときの値（名前の無い物・書庫に無い物・利用者名を決めていない。どの名前とも重ならないよう、文字列にしない）
export const NO_NAME: unique symbol = Symbol("no name")

// ページかフォルダの行 row（種類 kind）の名前（名前の無い物・行が無ければ undefined）。名前を引くのは、ここだけ:
// システムフォルダは、印の定義の title を naming の言語で引く（定義が機能台帳に無ければ名前の無い物）。ほかは行の title
export function rowTitle(row: unknown, kind: EntryKind, naming: Naming): string | undefined {
  if (typeof row !== "object" || row === null) return undefined
  const { title, systemFolder } = row as { title?: unknown; systemFolder?: unknown }
  if (kind !== "page" && typeof systemFolder === "string") {
    const def = naming.catalog.systemFolders.get(systemFolder)
    return def ? translate(naming.catalog.messages, naming.lang, def.title) : undefined
  }
  return typeof title === "string" && title !== "" ? title : undefined
}

// エントリ entry（種類 kind）の名前（名前の無い物・書庫に無い物は undefined）
export const titleOf = (
  { pages, folders }: Library,
  kind: EntryKind,
  entry: string,
  naming: Naming,
): string | undefined => rowTitle(kind === "page" ? pages[entry] : folders[entry], kind, naming)

// 名前 title を、同じ所の名前 taken と重ならない名前にする（重ならなければそのまま。重なれば「名前 2」から番号を付ける）
export function freeTitle(title: string, taken: readonly string[]): string {
  if (!taken.includes(title)) return title
  for (let n = 2; ; n++) {
    const made = `${title} ${n}`
    if (!taken.includes(made)) return made
  }
}

// 名前の重なりに数えるエントリ entry（種類 kind）の名前: titleOf の名前（隠しページは数えないので undefined）
const countedTitle = (library: Library, kind: EntryKind, entry: string, naming: Naming): string | undefined =>
  kind === "page" && library.pages[entry]?.hidden === true ? undefined : titleOf(library, kind, entry, naming)

// フォルダ folder の直下のエントリの名前（並びの順。名前の無い物と、隠しページは入らない。except のエントリは除く）
export function titlesIn(library: Library, folder: Folder, naming: Naming, except?: string): string[] {
  return libraryReferencesOf(folder).flatMap(r => {
    const title = r.id === except ? undefined : countedTitle(library, r.kind, r.id, naming)
    return title === undefined ? [] : [title]
  })
}

// 名前が重なったフォルダ clashes（titleClashes が挙げた物）の直下で、ほかの物と名前が重なるシステムフォルダの印（定義の id。無ければ undefined）
export function clashedSystemFolder(library: Library, clashes: readonly string[], naming: Naming): string | undefined {
  for (const id of clashes) {
    const folder = library.folders[id]
    if (!folder) continue
    const refs = libraryReferencesOf(folder)
    const titles = refs.map(r => countedTitle(library, r.kind, r.id, naming))
    for (const [i, r] of refs.entries()) {
      const mark = r.kind === "page" ? undefined : systemFolderOf(library.folders[r.id])
      if (mark !== undefined && titles[i] !== undefined && titles.filter(t => t === titles[i]).length > 1) return mark
    }
  }
  return undefined
}

// フォルダ f の直下で、名前が重ならないように数えるか（ゴミ箱・読めない物のフォルダ・バックヤードの直下は、名前が重なってよい。ゴミ箱の中のフォルダの直下は数える。
// バックヤードのブックは、持ち主のプラグインが名前でなくキーで引く）。重なりを確かめる titleClashes と、重なりに番号を付ける withFreeTitles の両方が、これで決める
const keepsTitlesApart = (f: Folder): boolean =>
  f.folderRole !== "trash" && f.folderRole !== "backyard" && !isUnreadableRole(f.folderRole)

// 書庫 library で、直下に同じ名前が重なっている書庫ホーム・フォルダ・ブック・バインダの id（keepsTitlesApart の物だけ。名前は naming で引く）
export function titleClashes(library: Library, naming: Naming): string[] {
  return Object.values(library.folders).flatMap(f => {
    if (!keepsTitlesApart(f)) return []
    const titles = titlesIn(library, f, naming)
    return new Set(titles).size === titles.length ? [] : [f.id]
  })
}

// エントリ entry（種類 kind）の名前を title にした書庫（名前を持たない物・書庫に無い物は null。同じ名前なら library のまま）。ロックは見ない
export function retitled(
  library: Library,
  kind: EntryKind,
  entry: string,
  title: string,
  naming: Naming,
): Library | null {
  const now = titleOf(library, kind, entry, naming)
  if (now === undefined) return null
  if (now === title) return library
  if (kind === "page")
    return {
      pages: { ...library.pages, [entry]: { ...library.pages[entry], title } as PageRow },
      folders: library.folders,
    }
  return {
    pages: library.pages,
    folders: { ...library.folders, [entry]: { ...library.folders[entry], title } as Folder },
  }
}

// 名前に番号を付けた物 1 つ: エントリの種類と id と、付けた名前
export interface FreedTitle {
  kind: EntryKind
  id: string
  title: string
}

// 書庫 library の、直下の名前の重なりを番号で直した書庫と、番号を付けた物（付けた順。純粋。同じ入力なら同じ結果、2 回行っても 1 回と同じ）。
// keepsTitlesApart のフォルダごとに、システムフォルダは名前を変えずに先に名前を取り、ほかは並びの先の物が名前を残して、後の物に「名前 2」から番号を付ける
// （番号は、そのフォルダのほかの物の名前とも重ならない）。ロックの掛かった物にも付ける。隠しページは数えず、番号も付けない。名前は naming で引く
export function withFreeTitles(library: Library, naming: Naming): { next: Library; freed: FreedTitle[] } {
  let next = library
  const freed: FreedTitle[] = []
  for (const id of Object.keys(library.folders).sort()) {
    const folder = library.folders[id]
    if (!folder || !keepsTitlesApart(folder)) continue
    const isSystem = (r: AnyEntryRef) => r.kind !== "page" && systemFolderOf(library.folders[r.id]) !== undefined
    const named = (r: AnyEntryRef) => countedTitle(next, r.kind, r.id, naming)
    const refs = libraryReferencesOf(folder)
    const kept = new Set(refs.filter(isSystem).flatMap(r => named(r) ?? []))
    for (const r of refs) {
      if (isSystem(r)) continue
      const title = named(r)
      if (title === undefined) continue
      if (!kept.has(title)) {
        kept.add(title)
        continue
      }
      const to = freeTitle(title, [...kept, ...refs.flatMap(o => named(o) ?? [])])
      const done = retitled(next, r.kind, r.id, to, naming)
      if (!done) continue
      next = done
      kept.add(to)
      freed.push({ kind: r.kind, id: r.id, title: to })
    }
  }
  return { next, freed }
}

// 隠しページ page を戻すときの名前: 入っているフォルダ（ブック・バインダを含む）の直下のほかの物と重ならなければ今の名前、重なれば番号を付けた名前
// （戻すページの側に付け、ほかの物の名前は変えない。戻すアクションが、戻す書き込みの中で名前に使う）。page が名前を持つページでなければ undefined
export function returnedTitle(library: Library, page: string, naming: Naming): string | undefined {
  const title = titleOf(library, "page", page, naming)
  const holder = placeOf(library.folders, page)?.holder
  if (title === undefined || !holder) return undefined
  return keepsTitlesApart(holder) ? freeTitle(title, titlesIn(library, holder, naming, page)) : title
}
