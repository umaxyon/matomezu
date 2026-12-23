// 置いたアイテムを引数に持つアクションの、引数の中の id の入る所（idRef の印）を辿る形（アクションの argsShapeFor）。確かめには使わない
import { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import { connectorSchema, contentSchema, shapeSchema } from "../../../core/placed"

// 項目 props（と中身 content）を持つ引数の値 args の、props を args の item のアイテムの項目の形で、content をその形の中身の形で辿る形（機能台帳に無いアイテムなら辿らない）
export function itemPropsArgsShape(catalog: CoreCatalog, args: unknown): z.ZodType {
  const item = typeof args === "object" && args !== null ? (args as { item?: unknown }).item : undefined
  const def = typeof item === "string" ? catalog.items.get(item) : undefined
  return z.looseObject({
    props: def?.props ?? z.unknown(),
    content: def?.kind === "shape" ? contentSchema(def) : z.unknown(),
  })
}

// 種類の分からない形の項目 props を持つ引数の、props を辿る形: 機能台帳の形のアイテムの項目の形の union（値の項目を全部持つ形のアイテムの全部が、同じ所に印を付けていれば辿る）
export function shapePropsArgsShape(catalog: CoreCatalog): z.ZodType {
  const props = [...catalog.items.values()].filter(d => d.kind === "shape").map(d => d.props)
  return z.looseObject({ props: props.length > 0 ? z.union(props) : z.unknown() })
}

// 置いたアイテムのデータ（read_book が返す形）を辿る形: 機能台帳の形のアイテムのデータの union（子の形も同じ）と、線のデータの union
export function placedItemsShapes(catalog: CoreCatalog): { shape: z.ZodType; connector: z.ZodType } {
  const defs = [...catalog.items.values()]
  const union = (all: z.ZodType[]) => (all.length > 0 ? z.union(all) : z.unknown())
  const shape: z.ZodType = z.lazy(() => shapes)
  const shapes = union(defs.flatMap(d => (d.kind === "shape" ? [shapeSchema(d, shape, false, true)] : [])))
  return { shape, connector: union(defs.flatMap(d => (d.kind === "connector" ? [connectorSchema(d)] : []))) }
}
