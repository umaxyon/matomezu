// ブックの並び（lineup）を変える: ページ・バインダ・参照エントリを足す・除く・並べ替える（データを書き換えず、新しい値を返す）。
// 並びを読むのは core の関数（lineupOf・pagesOf・findPage など）で、並びが守る決まりは perform が core の決まりで確かめ直す

import { bindersOf, findBinder, mapPages, NO_BINDER } from "../../../core/book"
import type { ItemPage } from "../../../core/placed"
import type { AnyPage, BinderEntry, LineupEntry, ReferenceEntry, StageLineup } from "../../../core/schema/book"

// ページをエントリにする。page に置いたアイテムがページのタイプの選んだものかは型では確かめられないので、ページの型だと言い張る
// （形は perform がアクションの後に機能台帳のブックの形で確かめ直す）
const entryOf = (page: ItemPage): AnyPage => page as AnyPage

// id の要素（ページかバインダ）と同じブックかバインダの並び: 並びに直に入っている要素ならブックの並び、バインダの中のページならそのバインダの並び
// （要素が無ければ空。在れば、その要素が並びに入っている）
export function siblingsOf(book: StageLineup, id: string): readonly LineupEntry[] {
  if (book.lineup.some(e => e.id === id)) return book.lineup
  return bindersOf(book).find(f => f.lineup.some(p => p.id === id))?.lineup ?? []
}

// ページを入れる所: 並びの index 番目（省けば末尾）か、バインダ binder の中の index 番目（省けば末尾）
export type PageInto = { index?: number } | { binder: string; index?: number }

const insertAt = <T>(list: readonly T[], item: T, index?: number): T[] =>
  index === undefined || index >= list.length ? [...list, item] : [...list.slice(0, index), item, ...list.slice(index)]

// 新しいページを入れる所: PageInto か、一緒に作るバインダ newBinder の中（バインダは並びの index 番目。省けば末尾）
export type NewPageInto = PageInto | { newBinder: NewBinder; index?: number }

// まだブックに入れていないページとバインダ（id は、足すときに振る）
export type NewPage = Omit<ItemPage, "id">
export type NewBinder = Omit<BinderEntry, "id" | "kind" | "lineup">

// ページ page（id を持たない中身）を into の所に足したブックと、振ったページの id と、一緒に作ったバインダの id（作らなければ NO_BINDER）。名指したバインダが無ければ NO_BINDER。
// id は newId の値そのまま（uuid）。ページの id を決めて足す口は無い（id はここで振る）。
// newId はアクションの run が受け取る物を渡す（core が、ブックの並びの中の id と重なる値と、先に返した値を飛ばす）
export function addPage<B extends StageLineup>(
  book: B,
  page: NewPage,
  into: NewPageInto,
  newId: () => string,
): { book: B; page: string; binder: string | typeof NO_BINDER } | typeof NO_BINDER {
  const id = newId()
  const { kind, ...rest } = page
  const entry = entryOf({ kind, id, ...rest })
  if ("newBinder" in into) {
    const binder: BinderEntry = {
      ...into.newBinder,
      kind: "binder",
      id: newId(),
      lineup: [entry],
    }
    return {
      book: { ...book, lineup: insertAt<LineupEntry>(book.lineup, binder, into.index) },
      page: id,
      binder: binder.id,
    }
  }
  if (!("binder" in into))
    return {
      book: { ...book, lineup: insertAt<LineupEntry>(book.lineup, entry, into.index) },
      page: id,
      binder: NO_BINDER,
    }
  if (findBinder(book, into.binder) === NO_BINDER) return NO_BINDER
  const lineup = book.lineup.map(e =>
    e.kind === "binder" && e.id === into.binder ? { ...e, lineup: insertAt(e.lineup, entry, into.index) } : e,
  )
  return { book: { ...book, lineup }, page: id, binder: NO_BINDER }
}

// ブック book から、id が page のページを除く
export function removePage<B extends StageLineup>(book: B, page: string): B {
  return mapPages(book, e => (e.id === page ? undefined : e))
}

// エントリ（ページかバインダ）を、同じ並びかバインダの中の index 番目（動かす物を除いて数える）へ動かす（並びに直に入っている物は並びの中、バインダの中のページはそのバインダの中。
// index が後ろすぎれば末尾。id が無いか、動かしても同じ場所なら何も変えない）
export function moveEntry<B extends StageLineup>(book: B, id: string, index: number): B {
  const moved = <E extends { id: string }>(list: readonly E[]): readonly E[] => {
    const from = list.findIndex(e => e.id === id)
    const at = Math.min(index, list.length - 1)
    const entry = list[from]
    if (!entry || from === at) return list
    const others = list.filter(e => e.id !== id)
    return [...others.slice(0, at), entry, ...others.slice(at)]
  }
  const top = moved(book.lineup)
  if (top !== book.lineup) return { ...book, lineup: top }
  // 並びに直に在る物は、動かなくてもバインダの中を探さない（バインダの id と同じ id の並びも在る）
  if (book.lineup.some(e => e.id === id)) return book
  const lineup = book.lineup.map(e => {
    if (e.kind !== "binder") return e
    const inside = moved(e.lineup)
    return inside === e.lineup ? e : { ...e, lineup: inside }
  })
  return lineup.every((e, i) => e === book.lineup[i]) ? book : { ...book, lineup }
}

// 空のバインダ binder（id を持たない）を並びの index 番目（省けば末尾）に足したブックと、振ったバインダの id（newId の値そのまま。newId は addPage と同じ）
export function addBinder<B extends StageLineup>(
  book: B,
  binder: NewBinder,
  newId: () => string,
  index?: number,
): { book: B; binder: string } {
  const made: BinderEntry = { ...binder, kind: "binder", id: newId(), lineup: [] }
  return { book: { ...book, lineup: insertAt<LineupEntry>(book.lineup, made, index) }, binder: made.id }
}

// id のバインダを、f の返すバインダに替える（場所は変えない）
export function putBinder<B extends StageLineup>(book: B, id: string, f: (binder: BinderEntry) => BinderEntry): B {
  return { ...book, lineup: book.lineup.map(e => (e.kind === "binder" && e.id === id ? f(e) : e)) }
}

// ブックの並びの index の所（無ければ末尾）に、of を指す参照エントリを足したブックと、その id（newId の値そのまま。newId は addPage と同じ。指す先が在るかは、書庫を読む perform が確かめる）
export function addReference<B extends StageLineup>(
  book: B,
  of: ReferenceEntry["of"],
  newId: () => string,
  index?: number,
): { book: B; reference: string } {
  const made: ReferenceEntry = { kind: "reference", id: newId(), of }
  return { book: { ...book, lineup: insertAt<LineupEntry>(book.lineup, made, index) }, reference: made.id }
}

// id の参照エントリを並びから除く（指す先には触らない）
export const removeReference = <B extends StageLineup>(book: B, id: string): B => ({
  ...book,
  lineup: book.lineup.filter(e => !(e.kind === "reference" && e.id === id)),
})

// id のバインダを、中のページごと除く
export function removeBinder<B extends StageLineup>(book: B, id: string): B {
  return { ...book, lineup: book.lineup.filter(e => !(e.kind === "binder" && e.id === id)) }
}
