// 接点ハンドルから引けるつなぐもの: どのコマンドがどのつなぐものを引くか（drawsConnector）と、形から引ける相手。
// 相手の答えは 2 段: 形の種類で決まる答え（core の connectsShapes）と、今ページにある物で決まる答え（定義の canDraw）

import type { CoreCatalog } from "../../../core/core-catalog"
import type { ConnectorData, ConnectorItemDef } from "../../../core/def/item"
import type { Point } from "../../../core/geom"
import { connectsShapes, type ItemPage, type PlacedShape, walkShapes } from "../../../core/placed"
import { type Warning, warning } from "../../../core/warnings"
import type { CommandId } from "../../../store/commands"
import type { PluginsCheckDef, StoreCatalog } from "../../../store/plugin"
import { allowedItems } from "../utils/allowed-items"
import type { Side } from "./handles"

declare module "../../../core/catalog" {
  interface CommandExtras {
    // 接点ハンドルから引いて離したときに、このつなぐものを引くコマンドの印（ステージで呼ぶコマンドだけ。1 つのつなぐものに 1 つ）。引数は ConnectArgs で呼ぶ
    drawsConnector?: ItemId
  }
  interface ConnectorItemExtras<D extends ConnectorData = ConnectorData> {
    // 今のページで、形 from から形 to へもう 1 本引けるか（同じ組に 2 本引かせないなど）。種類でつなげる形についてだけ聞く。書かなければ引ける
    canDraw?(page: ItemPage, from: string, to: string, catalog: CoreCatalog): boolean
  }
}

// drawsConnector のコマンドに渡す引数: 形 from の side の辺の接点ハンドルから引き、形 to の上の at（表示領域の左上からの画面の座標。ctx.toPaper で紙の位置にする）で離した
export interface ConnectArgs {
  from: string
  side: Side
  to: string
  at: Point
}

// 接点ハンドルから引けるつなぐものと、引くコマンド
export interface Drawable {
  def: ConnectorItemDef
  command: CommandId
  enabled: boolean // 描いている場所でコマンドを押せるか（認可ステップが止めているなら押せない）
}

// ページ page に置けるつなぐもののうち、引くコマンドのある物（並びはタイプが選んだ順。コマンドが 2 つ以上名乗っていれば初めの物）
export function drawablesOn(catalog: CoreCatalog, store: StoreCatalog, page: ItemPage): Omit<Drawable, "enabled">[] {
  const drawnBy = new Map<string, CommandId>()
  for (const [id, c] of store.commands)
    if (c.drawsConnector !== undefined && c.from !== "screen" && !drawnBy.has(c.drawsConnector))
      drawnBy.set(c.drawsConnector, id as CommandId)
  return allowedItems(catalog, page).flatMap(id => {
    const def = catalog.items.get(id)
    const command = drawnBy.get(id)
    return def?.kind === "connector" && command !== undefined ? [{ def, command }] : []
  })
}

// つなぐもの def で、いま形 from から to へ引けるか
const drawsNow = (catalog: CoreCatalog, page: ItemPage, def: ConnectorItemDef, from: PlacedShape, to: PlacedShape) =>
  connectsShapes(catalog, def, from, to) && (def.canDraw?.(page, from.id, to.id, catalog) ?? true)

// 形 from から、defs のどれかのつなぐものを引ける相手（どの深さの子の形も。from 自身は自分に戻る線として入る）
export function targetsFrom(
  catalog: CoreCatalog,
  page: ItemPage,
  defs: readonly ConnectorItemDef[],
  from: string,
): Set<string> {
  const shapes = walkShapes(page).map(s => s.shape)
  const start = shapes.find(s => s.id === from)
  if (!start) return new Set()
  return new Set(shapes.filter(s => defs.some(def => drawsNow(catalog, page, def, start, s))).map(s => s.id))
}

// 形 from から to へ離したときに選ぶつなぐもの: 種類でつなげる物の全部（free は、いま引けるか。コマンドを押せない物も引けない物として残す）。
// 数えるのが「いま引ける物」でないのは、1 つがもう引いてある・止められているときに、黙って別の種類を引かないため
export function choicesBetween<T extends Pick<Drawable, "def" | "enabled">>(
  catalog: CoreCatalog,
  page: ItemPage,
  drawables: readonly T[],
  from: string,
  to: string,
): (T & { free: boolean })[] {
  const shapes = new Map(walkShapes(page).map(s => [s.shape.id, s.shape]))
  const [a, b] = [shapes.get(from), shapes.get(to)]
  if (!a || !b) return []
  return drawables
    .filter(d => connectsShapes(catalog, d.def, a, b))
    .map(d => ({ ...d, free: d.enabled && drawsNow(catalog, page, d.def, a, b) }))
}

// 使われない drawsConnector（W047）: 機能台帳に無いか、つなぐものでないアイテムを名指す・スクリーンから呼ぶコマンド・同じつなぐものを先のコマンドが名乗っている
export const DRAWS_CONNECTOR_CHECK: PluginsCheckDef = (catalog, plugins) => {
  const taken = new Set<string>()
  return plugins.flatMap(p =>
    (p.commands ?? []).flatMap((c): Warning[] => {
      const connector = c.drawsConnector
      if (connector === undefined) return []
      const why =
        catalog.items.get(connector)?.kind !== "connector"
          ? "it is not a connector in the catalog"
          : c.from === "screen"
            ? "the command is called from a screen, not from a stage"
            : taken.has(connector)
              ? "another command draws it already"
              : null
      if (why === null) taken.add(connector)
      return why === null ? [] : [warning("W047", p.id, { id: c.id, connector, why })]
    }),
  )
}
