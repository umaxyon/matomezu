// ページの中で作る物の id: アイテムとその中身・タイプがページに足したフィールドの中の物（ツリーの節など）の、どの深さの id とも重ならない値を振る。
// 中の作りは知らずに、id を持つ物をたどって集める。見るのは渡したページの中だけ（ブックのほかのページの id と重ならないことは、core がアクションの run に渡す newId が守る。core/perform-run.ts の runAction）

import type { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ConnectorData, ShapeData } from "../../../core/def/item"
import { idlessPaths } from "../../../core/id-ref"
import { idMaker, idsIn } from "../../../core/ids"
import type { ItemPage } from "../../../core/placed"

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    // false なら、中の id を振り直した写し（renewedIds）で壊れる形（中の id を指す項目を持つなど）。コピーして貼るときも、ページを複製するときも写さない。書かなければ写せる
    survivesRenewedIds?: false
  }
  interface ConnectorItemExtras<D extends ConnectorData = ConnectorData> {
    // 項目（props）のうち、端の形の中身の id を指す物の名前（線の接点パートなど）。写し（renewedIds）は、写した中の id ならこれも付け替える
    idProps?: readonly string[]
  }
}

// 値 value の中（どの深さも）に、id を振り直した写しで壊れる形（定義の survivesRenewedIds が false）が無いか
export function survivesRenewedIds(catalog: CoreCatalog, value: unknown): boolean {
  if (Array.isArray(value)) return value.every(v => survivesRenewedIds(catalog, v))
  if (typeof value !== "object" || value === null) return true
  const { item } = value as { item?: unknown }
  const def = typeof item === "string" ? catalog.items.get(item) : undefined
  if (def?.kind === "shape" && def.survivesRenewedIds === false) return false
  return Object.values(value).every(v => survivesRenewedIds(catalog, v))
}

// ページ page の中で作る物の id を、続けて何個でも振る関数（そのページの中身のどの深さの id とも、振った id どうしも重ならない。ページの id は含めない）
export function contentIdMaker(page: ItemPage, newId: () => string): () => string {
  const { id: _page, ...content } = page
  return idMaker(newId, idsIn(content))
}

// 値 value の中の id（どの深さのオブジェクトの id）を、ページ page の中身のどの id とも重ならない新しい id に振り直した写し。
// 指す相手（つなぐものと、タイプが足したフィールドの中の from・to）と、つなぐものの定義の idProps の項目も、写した中の id なら付け替える（写しの外の id はそのまま）。同じ newId の並びなら同じ id になる
export function renewedIds<T>(catalog: CoreCatalog, page: ItemPage, value: T, newId: () => string): T {
  const { id: _page, ...content } = page
  const make = idMaker(newId, idsIn(content))
  const idProps = (item: unknown): readonly string[] => {
    const def = typeof item === "string" ? catalog.items.get(item) : undefined
    return def?.kind === "connector" ? (def.idProps ?? []) : []
  }
  return renamedIn(value, new Map(idsIn(value).map(id => [id, make()])), idProps)
}

// 形 schema の値 value のうち、id を持つ物の形の所で id を書いていない物に、id を振った写し。
// 書いた id はそのまま。ただし、ページ page の中身か taken の id と重なる物と、value の中で前に書いた id と重なる物は振り直す（renewedIds と同じく、ページの id と重ねない）。
// 振る id は、ページの中身のどの id とも、value に書いた id とも、taken とも、振った id どうしも重ならない。同じ newId の並びなら同じ id になる
export function idsFilled<T>(
  schema: z.ZodType,
  page: ItemPage,
  value: T,
  newId: () => string,
  taken: Iterable<string> = [],
): T {
  const { id: _page, ...content } = page
  const used = new Set([...idsIn(content), ...taken])
  const make = idMaker(newId, [...used, ...idsIn(value)])
  const lacks = (id: unknown) => {
    if (typeof id !== "string" || used.has(id)) return true
    used.add(id)
    return false
  }
  return idlessPaths(schema, value, lacks).reduce<T>((v, path) => filledAt(v, path, make()), value)
}

// 値 value の、道 path の所の物に id を書いた写し（id は物の頭に置く）
function filledAt<T>(value: T, path: readonly (string | number)[], id: string): T {
  if (path.length === 0) {
    const { id: _was, ...rest } = value as { id?: unknown }
    return { id, ...rest } as T
  }
  const [head, ...rest] = path
  if (Array.isArray(value)) return value.map((v, i) => (i === head ? filledAt(v, rest, id) : v)) as T
  const obj = value as Record<string, unknown>
  return { ...obj, [head as string]: filledAt(obj[head as string], rest, id) } as T
}

// 短い id を 1 つ振る: newId（アクションの文脈が振る値）から作り、taken と重なれば振り直す（core の idMaker の 1 つ目）
export function freshId(newId: () => string, taken: Iterable<string>): string {
  return idMaker(newId, taken)()
}

// 値 value の中の id（どの深さのオブジェクトの id・from・to の文字列）を、表 renamed で新しい id に置き換えた写し（作りは変わらない。from・to はつなぐものの端のほか、タイプが足したフィールドの中の物も同じ表で付け替える）。
// idProps はアイテムの id から、その項目（props）のうち中身の id を指す物の名前（つなぐものの idProps）
function renamedIn<T>(
  value: T,
  renamed: ReadonlyMap<string, string>,
  idProps: (item: unknown) => readonly string[],
): T {
  if (Array.isArray(value)) return value.map(v => renamedIn(v, renamed, idProps)) as T
  if (typeof value !== "object" || value === null) return value
  const refs = idProps((value as { item?: unknown }).item)
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      (k === "id" || k === "from" || k === "to") && typeof v === "string"
        ? (renamed.get(v) ?? v)
        : k === "props" && refs.length > 0 && typeof v === "object" && v !== null
          ? Object.fromEntries(
              Object.entries(renamedIn(v, renamed, idProps)).map(([pk, pv]) => [
                pk,
                refs.includes(pk) && typeof pv === "string" ? (renamed.get(pv) ?? pv) : pv,
              ]),
            )
          : renamedIn(v, renamed, idProps),
    ]),
  ) as T
}
