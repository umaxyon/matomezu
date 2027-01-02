// システムフォルダ: base のドキュメントとワークルームと、物を置かせないシステムフォルダの印（定義の拡張ポイント holdsNothing）・1 つのタイプのページだけを置くシステムフォルダの印（holdsPageType）と、それを守る認可ステップ。
// 足りない行を足し、決めた順に並べ、名前の当たる物に番号を付けるのは、core の読む関数（core/library-settle.ts の settleLibrary）

import { findPage } from "../../../core/book"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import { ANY_PAGE_TYPE } from "../../../core/def/action"
import type { PermissionDef, PlaceFolder } from "../../../core/def/permission"
import { freeTitle, NO_NAME } from "../../../core/entry-titles"
import { problem } from "../../../core/errors"
import type { Folders } from "../../../core/folders"
import { systemFolderOf } from "../../../core/folders-tree"
import { splitId } from "../../../core/names"
import { kit } from "../kit"

// 物を置かせない印（定義オブジェクトの拡張ポイントに書き足す）。true を書いたシステムフォルダとその下には、利用者も AI も物を入れない・作らない（HOLDS_NOTHING が止める）。
// フォルダの中身の代わりに出すビュー（スロット @matomezu/base:system-folder-view。folder-view.tsx）を名乗れるのは、この印のあるシステムフォルダだけ（中に物が在っても見えないため）
// 1 つのタイプのページだけを置く印（同じく拡張ポイントに書き足す。同じプラグインのページのタイプの id）。書いたシステムフォルダとその下には、そのタイプのページとフォルダだけを置き、
// そのタイプのページは、そこにだけ置く（HOLDS_PAGE_TYPE が止める。画像のフォルダ・データセットのフォルダ）
declare module "../../../core/catalog" {
  interface SystemFolderExtras {
    holdsNothing?: true
    holdsPageType?: PageTypeId
  }
}

export const DOCUMENTS = kit.defineSystemFolder({
  id: "documents",
  title: "Documents",
  order: 40,
  aiDescription: "Always among the first entries of the library home.",
})

// AI の read_folder が、呼んだ AI 自身の作業机を指すのに受ける名前（作業机はデータに無い物なので、フォルダの id でない。常駐の myWorkdeskFolder と同じ。internal/server/workdesk_test.go が見張る）
export const MY_WORKDESK = "my-workdesk"

// ワークルーム: 中には何も置かない
export const WORKROOMS = kit.defineSystemFolder({
  id: "workrooms",
  title: "Workrooms",
  order: 10,
  holdsNothing: true,
  aiDescription: `Read your workdesk with read_folder, folder "${MY_WORKDESK}", and add pages to your worker book with ${kit.name("worker-page-add")}.`,
})

// システムフォルダの印 mark が、物を置かせない印を書いた定義か
export const holdsNothing = (catalog: CoreCatalog, mark: string | undefined): boolean =>
  mark !== undefined && catalog.systemFolders.get(mark)?.holdsNothing === true

// 書庫のフォルダの列 over（近い順）の、どれかが物を置かせないシステムフォルダか
const underHoldsNothing = (catalog: CoreCatalog, over: readonly PlaceFolder[] | "none"): boolean =>
  over !== "none" && over.some(f => holdsNothing(catalog, systemFolderOf(f)))

// 物を置かせないシステムフォルダの中: そのフォルダとその下には、利用者も AI も物を入れない・作らない
export const HOLDS_NOTHING = kit.definePermission({
  id: "holds-nothing",
  title: "Nothing goes in this system folder",
  aiDescription: "nothing can be put in or made in this system folder (such as the workrooms folder)",
  denies: (q, { catalog }) => q.kind === "place" && underHoldsNothing(catalog, q.into),
  keeps: (c, { catalog }) => c.kind !== "place" || !underHoldsNothing(catalog, c.after),
})

// フォルダの列 over（近い順）の、いちばん近い、1 つのタイプのページだけを置くシステムフォルダのそのタイプ（無い・書庫のフォルダの中でないなら undefined）
function heldTypeUnder(catalog: CoreCatalog, over: readonly PlaceFolder[] | "none"): string | undefined {
  if (over === "none") return undefined
  for (const f of over) {
    const mark = systemFolderOf(f)
    const type = mark === undefined ? undefined : catalog.systemFolders.get(mark)?.holdsPageType
    if (type !== undefined) return type
  }
  return undefined
}

// ページのタイプ type を、1 つのタイプのページだけを置くシステムフォルダが名乗っているか
const homedType = (catalog: CoreCatalog, type: string | undefined): boolean =>
  type !== undefined && [...catalog.systemFolders.values()].some(f => f.holdsPageType === type)

type Query = Parameters<PermissionDef["denies"]>[0]
type Check = Parameters<NonNullable<PermissionDef["keeps"]>>[0]
type Entry = { kind: string; pageType?: string }

// 行う前: 置き場所の問い（入れる先が、どのタイプだけを置くフォルダの下か）と、ブックにそのタイプのページを作る問い。見せ方のための問いで、守るのは行った後の確かめ
function deniesHeld(q: Query, catalog: CoreCatalog): boolean {
  if (q.kind === "place") {
    const held = heldTypeUnder(catalog, q.into)
    const entry: Entry = q.entry
    if (entry.kind === "page" && homedType(catalog, entry.pageType)) return held !== entry.pageType
    // 作るページのタイプがまだ決まっていなければ、まだ止めない
    if (entry.kind === "page" && entry.pageType === ANY_PAGE_TYPE) return false
    // 在るフォルダは、そのフォルダの中で動かすこともある（どこから来たかは、行った後の確かめで分かる）
    return held !== undefined && entry.kind !== "folder"
  }
  return q.kind === "folder" && q.where !== undefined && "creates" in q.where && homedType(catalog, q.where.creates)
}

// 行った後: 直の入れ物が変わった物ごとの、前と後がどのタイプだけを置くフォルダの下か。ブックにそのタイプのページが入っていないか
function keepsHeld(c: Check, catalog: CoreCatalog): boolean {
  if (c.kind === "place") {
    const after = heldTypeUnder(catalog, c.after)
    const entry: Entry = c.entry
    if (entry.kind === "page" && homedType(catalog, entry.pageType))
      return c.after === "none" || after === entry.pageType
    if (entry.kind !== "folder") return after === undefined
    // フォルダ: ゴミ箱へ出す・作る・ゴミ箱から戻すのはよい。ほかは、違うフォルダの下との間を行き来しない
    return c.after === "none" || c.before === "none" || after === heldTypeUnder(catalog, c.before)
  }
  if (c.kind !== "folder" || !c.after) return true
  const book = c.after
  return !c.changes.pages.some(p => {
    if (p.change !== "added" && p.change !== "movedIn") return false
    const found = findPage(book, p.id)
    return typeof found === "object" && homedType(catalog, found.page.type)
  })
}

// 1 つのタイプのページだけを置くシステムフォルダの中と外を分ける: そのタイプのページはそのフォルダとその下にだけ置き（外のフォルダ・ブックへ出さず、ほかの所には作らない）、
// ほかの物（ほかのタイプのページ・ブック・バインダ）は中へ入れない。フォルダは中で作り、中で動かせるが、外との間では動かさない。ゴミ箱へは出せ、ゴミ箱から元の所へ戻せる
export const HOLDS_PAGE_TYPE = kit.definePermission({
  id: "holds-page-type",
  title: "Pages stay in their system folder",
  aiDescription:
    "pages of a type a system folder holds (such as image pages in the images folder) are only in that folder and in its folders (not in books or other folders), and nothing else goes in that folder",
  denies: (q, { catalog }) => deniesHeld(q, catalog),
  keeps: (c, { catalog }) => keepsHeld(c, catalog),
})

// holdsPageType は、同じプラグインのページのタイプを名指し、ほかのシステムフォルダと同じタイプを名指さない
export const HOLDS_PAGE_TYPE_CHECK: CatalogCheckDef = catalog => {
  const held = new Map<string, string>()
  return [...catalog.systemFolders.values()].flatMap(f => {
    const type = f.holdsPageType
    if (type === undefined) return []
    if (!catalog.pageTypes.has(type) || splitId(type).owner !== splitId(f.id).owner)
      return [problem("E436", { id: f.id, type })]
    const other = held.get(type)
    if (other !== undefined) return [problem("E437", { id: f.id, type, other })]
    held.set(type, f.id)
    return []
  })
}

// 印 mark のシステムフォルダの id（書庫の表に無ければ undefined）
export const systemFolderIdOf = (folders: Folders, mark: string): string | undefined =>
  Object.values(folders).find(f => systemFolderOf(f) === mark)?.id

// 書庫にシステムフォルダが無いときの値（systemFolderIn）
export const NO_SYSTEM_FOLDER = "none"

// 書庫の、印 mark のシステムフォルダの id（行が無ければ NO_SYSTEM_FOLDER）
export const systemFolderIn = (folders: Folders, mark: string): string =>
  systemFolderIdOf(folders, mark) ?? NO_SYSTEM_FOLDER

// フォルダ folder の直下のページの名前と、名前 name が重ならない名前（重なれば「名前 2」から。常駐の移しと同じ番号の付け方）。
// pageTitle はページの名前を引く口（コマンドの文脈の物）。フォルダが無ければ name のまま
export function freePageTitleIn(
  ctx: { folders: Folders; pageTitle(page: string): string | typeof NO_NAME },
  folder: string,
  name: string,
): string {
  const taken = (ctx.folders[folder]?.lineup ?? []).flatMap(r => {
    const title = r.kind === "page" ? ctx.pageTitle(r.id) : NO_NAME
    return title === NO_NAME ? [] : [title]
  })
  return freeTitle(name, taken)
}

// タイプ type のページだけを置くシステムフォルダの印（無ければ undefined）
export const systemFolderOfType = (catalog: Pick<CoreCatalog, "systemFolders">, type: string): string | undefined =>
  [...catalog.systemFolders.values()].find(f => f.holdsPageType === type)?.id
