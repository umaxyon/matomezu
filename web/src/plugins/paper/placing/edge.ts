// 形のメニューで付け外しを選び、次のクリックで親の辺か通常の置き先を決める。
import {
  type CommandActions,
  type CommandContext,
  type CoreCatalog,
  findShape,
  type ItemPage,
  NO_ITEM,
  type Point,
  walkShapes,
} from "../../../plugin-api"
import { hasOpenedPage, NO_SIZE, nearestEdge, placedSize } from "../../base"
import { kit } from "../kit"
import { ITEM_REPARENT } from "./actions"
import { dropTarget, nests } from "./reparent"

export const EDGE_PICK = kit.name("edge-pick")

function eligible(ctx: CommandContext, item: string, attached: boolean) {
  if (!hasOpenedPage(ctx) || !ctx.catalog.pageTypes.get(ctx.page.type)?.items.edgeAttachment) return false
  const found = findShape(ctx.page, item)
  return found !== NO_ITEM && !nests(ctx.catalog, found.shape.item) && !!found.shape.edgeAttachment === attached
}

function pick(_ctx: CommandContext, a: CommandActions, { item }: { item: string }) {
  a.select([item])
  a.setEditing(EDGE_PICK)
}

export const PAPER_ATTACH = kit.defineCommand({
  id: "paper-attach",
  title: "Attach to edge",
  performs: [ITEM_REPARENT.id],
  permissionScope: "opened-page",
  when: hasOpenedPage,
  accepts: (ctx, { item }) => eligible(ctx, item, false),
  run: pick,
})
export const PAPER_DETACH = kit.defineCommand({
  id: "paper-detach",
  title: "Detach from edge",
  performs: [ITEM_REPARENT.id],
  permissionScope: "opened-page",
  when: hasOpenedPage,
  accepts: (ctx, { item }) => eligible(ctx, item, true),
  run: pick,
})

// 隣り合う囲みは最も近い縁を選ぶ。同距離なら手前の形を優先する。
export function edgeTarget(catalog: CoreCatalog, page: ItemPage, point: Point) {
  const targets = walkShapes(page).flatMap(({ shape, at }) => {
    if (!nests(catalog, shape.item)) return []
    const size = placedSize(catalog, shape)
    if (size === NO_SIZE) return []
    const hit = nearestEdge(size, { x: point.x - at.x, y: point.y - at.y })
    return hit.distance > 12 ? [] : [{ parent: shape.id, at, size, ...hit }]
  })
  return targets.reverse().sort((a, b) => a.distance - b.distance)[0]
}

export const PAPER_EDGE_PLACE = kit.defineCommand({
  id: "paper-edge-place",
  title: "Reparent item",
  performs: [ITEM_REPARENT.id],
  permissionScope: "opened-page",
  when: ctx => hasOpenedPage(ctx) && ctx.stage.editing === EDGE_PICK,
  run: (ctx, a, point: Point) => {
    if (!hasOpenedPage(ctx)) return
    const item = ctx.stage.selection[0]
    if (!item) return
    const page = ctx.page
    const found = findShape(page, item)
    if (found === NO_ITEM) return
    const on = { page: page.id }
    if (found.shape.edgeAttachment) {
      const parent = dropTarget(ctx.catalog, page, item, point)
      const size = placedSize(ctx.catalog, found.shape)
      if (size === NO_SIZE) return
      const at = { x: point.x - size.w / 2, y: point.y - size.h / 2 }
      a.perform(ITEM_REPARENT.id, { item, parent, at, crowd: "push" }, on)
    } else {
      const hit = edgeTarget(ctx.catalog, page, point)
      if (!hit) return
      a.perform(ITEM_REPARENT.id, { item, parent: hit.parent, edgeAttachment: hit.edgeAttachment }, on)
    }
    a.setEditing("none")
  },
})
