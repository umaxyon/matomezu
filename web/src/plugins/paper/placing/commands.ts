// 紙のビューから置く・動かすコマンド。画面の座標を受け取り、紙の上の座標に直してアクションを呼ぶ

import {
  areaOf,
  type CommandActions,
  type CommandContext,
  connectorsOf,
  findShape,
  type MessageKey,
  NO_DIALOG,
  NO_ITEM,
  NO_PAPER,
  NO_PLACING,
  NO_PROPS,
  PAGE_ITSELF,
  type Point,
  type ShapeAddArgs,
  type ShapeEditArgs,
  type ShapeParent,
  type StageView,
  shapesOf,
  WRITTEN,
} from "../../../plugin-api"
import {
  amongSelected,
  CANNOT_RESIZE,
  type Edges,
  hasOpenedPage,
  NO_FIGURE,
  PLACE_OFFSET,
  refusalMessage,
  refusalToast,
  shapeDialogsOf,
  shapeFigureOf,
  toPaperDelta,
  whenPerformed,
} from "../../base"
import { kit } from "../kit"
import { ITEM_MOVE, ITEM_PLACE, ITEM_REMOVE, ITEM_REPARENT, ITEM_RESIZE, ITEM_UPDATE, inPlaceOf } from "./actions"
import { NO_FREE_SPOT } from "./crowd"
import type { Came } from "./drag"
import { nearestMove, stretchedBy } from "./items"
import { placeTarget, placingShape } from "./place-target"
import { leastPushReparent, nearestReparent, prepareReparent } from "./reparent"
import { figureStretched } from "./shown"

// 貼ったファイルを置く所: ステージの上の点 pointer が、ステージ stage の描く広さ（伸びるページなら印刷区画を並べた広さ）の紙の上なら pointer、外なら NO_PAPER（最初の空きに置く）
export function pastedAt(
  stage: Pick<StageView, "opened">,
  toPaperAt: (p: Point) => Point | typeof NO_PAPER,
  pointer: Point,
): Point | typeof NO_PAPER {
  const area = areaOf(stage)
  const at = toPaperAt(pointer)
  if (area === NO_PAPER || at === NO_PAPER) return NO_PAPER
  return at.x >= 0 && at.y >= 0 && at.x <= area.w && at.y <= area.h ? pointer : NO_PAPER
}

// 置こうとしているアイテムの左上（紙の上）。ポインタ（表示領域の左上から）を PLACE_OFFSET だけ戻した所を、toPaperAt で紙の上の点に直す
export function placeAt(toPaperAt: (p: Point) => Point | typeof NO_PAPER, pointer: Point): Point | typeof NO_PAPER {
  return toPaperAt({ x: pointer.x - PLACE_OFFSET.x, y: pointer.y - PLACE_OFFSET.y })
}

type Placing = { item: string; props: Readonly<Record<string, unknown>> | typeof NO_PROPS }

// 置いたアイテム placed（アイテム item）を選ぶ。その場で書く形（紙の in-place を持つ形）なら、その場の編集の added を始める
function choosePlaced(ctx: CommandContext, a: CommandActions, placed: string, item: string): void {
  a.select([placed])
  const inPlace = inPlaceOf(ctx.catalog, item)
  if (inPlace) a.setEditing(inPlace.added)
}

// アイテム placing を、左上が紙の上の at に来るよう置く（point はポインタの指す紙の上の点で、どの形の中に入れるかを決める。PAPER_PLACE と PAPER_DROP の中身）。置けたら true（追加のダイアログを開いたときも true。置くのをやめるのは呼んだ側）
function placeItem(
  ctx: CommandContext,
  a: CommandActions,
  at: Point | typeof NO_PAPER,
  point: Point | typeof NO_PAPER,
  placing: Placing,
): boolean {
  const shape = placingShape(ctx.catalog, placing.item, placing.props)
  if (at === NO_PAPER || point === NO_PAPER || !hasOpenedPage(ctx) || !shape) return false
  const page = ctx.page
  const target = placeTarget(ctx.catalog, page, point, at, shape)
  if (!target) {
    a.showToast({ kind: "warn", message: kit.message("No free spot") })
    return false
  }
  if (!target.fits) {
    a.showToast({ kind: "warn", message: kit.message("Does not fit on the paper") })
    return false
  }
  // 空きに置くなら座標を渡さず、中身を決めた大きさで item-place が空きを選ぶ
  const where = {
    ...(target.free ? {} : { at: target.at }),
    ...(target.parent === PAGE_ITSELF ? {} : { parent: target.parent }),
  }
  // 項目の値 props で置いて選ぶ。断られたら断りの文
  const place = (props: Readonly<Record<string, unknown>> | typeof NO_PROPS): MessageKey | typeof WRITTEN => {
    const given = props === NO_PROPS ? {} : { props }
    const done = a.perform(ITEM_PLACE.id, { ...where, item: placing.item, ...given, crowd: "push" }, { page: page.id })
    if (!done.ok) {
      const fallback = "kind" in done && done.kind === NO_FREE_SPOT ? "No free spot" : "Does not fit on the paper"
      return refusalMessage(ctx.catalog, done, kit.message(fallback))
    }
    whenPerformed(done, placed => choosePlaced(ctx, a, placed.item, placing.item))
    return WRITTEN
  }
  // 形の定義が名指す追加のダイアログ（無ければそのまま置く。置こうとしている物が項目の値を持っていれば、聞かずにその値で置く）
  const dialog = shapeDialogsOf(ctx.catalog, placing.item).add
  if (dialog !== NO_DIALOG && placing.props === NO_PROPS) {
    a.stopPlacing()
    const args: ShapeAddArgs = { page: page.id, place }
    a.openDialog(dialog, args)
    return true
  }
  const refused = place(placing.props)
  if (refused !== WRITTEN) {
    a.showToast({ kind: "warn", message: refused })
    return false
  }
  return true
}

// 置こうとしているアイテムを、ポインタの所に置く（置く先は place-target.ts の placeTarget: 子を持てる形の上ならその中、子を持てない形の上ならその親の中の空き）。
// ほかの形とぶつかれば押す（crowd: push）。置けたら置くのをやめ、置いたアイテムを選ぶ。空きが無い・置けない（紙からはみ出す。押しても収まらない）ならトーストで知らせる（空きが無いのと、紙に収まらないのは別の文）。
// 追加のダイアログのあるアイテム（箱・リスト）は、置くのをやめて追加のダイアログを開き、置き方（ShapeAddArgs の place。置く所を閉じ込める）を渡す。
// ダイアログは中身を決めて place を呼び、断られれば閉じずにその文を出す
export const PAPER_PLACE = kit.defineCommand({
  id: "paper-place",
  performs: [ITEM_PLACE.id],
  permissionScope: "opened-page",
  placesItem: true,
  title: "Place item",
  run: (ctx, a, pointer: Point) => {
    const placing = ctx.stage.placing
    if (placing !== NO_PLACING && placeItem(ctx, a, placeAt(ctx.toPaper, pointer), ctx.toPaper(pointer), placing))
      a.stopPlacing()
  },
  when: ctx => hasOpenedPage(ctx) && ctx.stage.placing !== NO_PLACING,
})

// 外から落としたか貼ったファイルから作ったアイテム item（項目の値 props）を、左上がポインタ pointer の所から右へ shift（紙の px）の所に来るよう置く
// （置き方は PAPER_PLACE と同じ。置こうとしている物は変えない）。pointer が NO_PAPER なら（貼ったときに、ポインタが紙の上を通っていない）、ページの最初の空きに置く。
// ファイルを取り込む間に開いているページが替わっていたら（落としたページ page でなければ）置かない
export const PAPER_DROP = kit.defineCommand({
  id: "paper-drop",
  performs: [ITEM_PLACE.id],
  permissionScope: "opened-page",
  placesItem: true,
  title: "Place item",
  run: (
    ctx,
    a,
    args: {
      page: string
      pointer: Point | typeof NO_PAPER
      shift: number
      item: string
      props: Readonly<Record<string, unknown>>
    },
  ) => {
    if (!hasOpenedPage(ctx) || ctx.page.id !== args.page) return
    if (args.pointer === NO_PAPER) {
      const done = a.perform(
        ITEM_PLACE.id,
        { item: args.item, props: args.props, crowd: "push" },
        { page: ctx.page.id },
      )
      if (done.ok) whenPerformed(done, placed => choosePlaced(ctx, a, placed.item, args.item))
      else a.showToast(refusalToast(ctx.catalog, done, kit.message("No free spot")))
      return
    }
    const at = ctx.toPaper(args.pointer)
    const shifted = at === NO_PAPER ? NO_PAPER : { x: at.x + args.shift, y: at.y }
    placeItem(ctx, a, shifted, shifted, args)
  },
  when: hasOpenedPage,
})

// 形 item が編集のダイアログを持つか。
// いくつか選んでいて、その中の物を右クリックしたなら、メニューは選んだ物全部に向けるので出さない
function editable(ctx: CommandContext, item: string): boolean {
  if (amongSelected(ctx.stage.selection, item)) return false
  const placed = hasOpenedPage(ctx) ? findShape(ctx.page, item) : NO_ITEM
  return placed !== NO_ITEM && shapeDialogsOf(ctx.catalog, placed.shape.item).edit !== NO_DIALOG
}

// アイテムの中身を変えるダイアログを開く（アイテムの定義の dialogs.edit。どの深さの子の形も）。開いているページに無いアイテムなら何もしない。
// 右クリックのメニューでは「設定」として出す
export const PAPER_EDIT = kit.defineCommand({
  id: "paper-edit",
  performs: [ITEM_UPDATE.id],
  permissionScope: "opened-page",
  title: "Settings…",
  run: (ctx, a, { item }: { item: string }) => {
    if (!hasOpenedPage(ctx)) return
    const placed = findShape(ctx.page, item)
    const dialog = placed !== NO_ITEM ? shapeDialogsOf(ctx.catalog, placed.shape.item).edit : NO_DIALOG
    if (dialog === NO_DIALOG) return
    const page = ctx.page.id
    // 項目は item-update で書く（紙に収まらなければ断る）
    const update = (props: Readonly<Record<string, unknown>>) => {
      const done = a.perform(ITEM_UPDATE.id, { item, props: { ...props } }, { page })
      return done.ok ? WRITTEN : refusalMessage(ctx.catalog, done, kit.message("Does not fit on the paper"))
    }
    const args: ShapeEditArgs = { page, item, update }
    a.openDialog(dialog, args)
  },
  when: hasOpenedPage,
  // 編集のダイアログを持つ形のときだけ出す
  accepts: (ctx, { item }) => editable(ctx, item),
})

// 選んでいる物が、開いているページのアイテム（どの深さの形も、つなぐものも）だけか（リストの行など、形の中の物が混じれば、ほかのコマンドの物）
export function itemsSelected(ctx: CommandContext): boolean {
  const { selection } = ctx.stage
  if (!hasOpenedPage(ctx) || selection.length === 0) return false
  const page = ctx.page
  const connectors = new Set(connectorsOf(page).map(c => c.id))
  return selection.every(id => connectors.has(id) || findShape(page, id) !== NO_ITEM)
}

// 選んでいるアイテムを全部消し、選択を外す（アイテムだけを選んでいるときに出す）
export const PAPER_DELETE = kit.defineCommand({
  id: "paper-delete",
  performs: [ITEM_REMOVE.id],
  permissionScope: "selection",
  title: "Delete",
  run: (ctx, a) => {
    const { selection } = ctx.stage
    if (!hasOpenedPage(ctx) || selection.length === 0) return
    const done = a.perform(ITEM_REMOVE.id, { items: [...selection] }, { page: ctx.page.id })
    if (done.ok) a.select([])
  },
  when: itemsSelected,
})

// 開いているページの、ページの形（子の形は除く）と、両端がどちらもページの形のつなぐものを全部選ぶ
export const PAPER_SELECT_ALL = kit.defineCommand({
  id: "paper-select-all",
  shownToVisitors: true,
  title: "Select all",
  run: (ctx, a) => {
    if (!hasOpenedPage(ctx)) return
    const page = ctx.page
    const shapes = new Set(shapesOf(page).map(s => s.id))
    const connectors = connectorsOf(page).filter(c => shapes.has(c.from) && shapes.has(c.to))
    a.select([...shapes, ...connectors.map(c => c.id)])
  },
  when: hasOpenedPage,
})

// アイテムを、画面の上で動いた量だけ動かす（came はドラッグの通り道で覚えた、相手ごとの先端が来た向き）。
// 動いた量では収まらないとき（紙や子の領域の端の外・近すぎる所）は、収まる一番近い所まで寄せる（nearestMove）。どこにも収まらなければ動かさない
export const PAPER_MOVE = kit.defineCommand({
  id: "paper-move",
  performs: [ITEM_MOVE.id],
  permissionScope: "opened-page",
  title: "Move items",
  run: (ctx, a, args: { items: readonly string[]; by: Point; came?: Came }) => {
    if (!hasOpenedPage(ctx) || args.items.length === 0) return
    const page = ctx.page
    const asked = toPaperDelta(ctx.stage, args.by)
    const came = args.came && { came: { ...args.came } }
    const crowd = "push" as const
    const by = nearestMove(ctx.catalog, page, args.items, asked, args.came) || asked
    a.perform(ITEM_MOVE.id, { items: [...args.items], by, crowd, ...came }, { page: page.id })
  },
  when: hasOpenedPage,
})

// 形 1 つのドラッグを、入れる先の上で離したとき: 形 item を、画面の上で動いた量 by だけ動かした所で、形 parent の中へ入れる（null はページへ出す）。
// 今と同じ親なら、その中で動かすだけ（item-move。収まる一番近い所へ寄せる）。入れるときは、押す形が無い所を、離した形が押す形より右なら右・左なら左へ、同じ高さと、上下にずらした所から探して離した所に近い方へ入れ、無ければ押す形の数・押す量が少ない所へ入れる（leastPushReparent）。入れられなければ、入れる先の子の領域の左上（ページなら今の位置）へ寄せ、入れられる一番近い所へ入れる（nearestReparent）。どこにも入れられなければ何もしない
export const PAPER_REPARENT = kit.defineCommand({
  id: "paper-reparent",
  performs: [ITEM_REPARENT.id, ITEM_MOVE.id],
  permissionScope: "opened-page",
  title: "Reparent item",
  run: (ctx, a, args: ({ item: string } | { items: readonly string[] }) & { parent: ShapeParent; by: Point }) => {
    if (!hasOpenedPage(ctx)) return
    const page = ctx.page
    const items = "item" in args ? [args.item] : [...args.items]
    const item = items[0]
    if (!item) return
    const found = findShape(page, item)
    if (found === NO_ITEM) return
    const by = toPaperDelta(ctx.stage, args.by)
    const on = { page: page.id }
    if (found.parent === args.parent) {
      const near = nearestMove(ctx.catalog, page, items, by)
      a.perform(ITEM_MOVE.id, { items, by: near || by, crowd: "push" }, on)
      return
    }
    const selection = items.length === 1 ? item : prepareReparent(ctx.catalog, page, items, args.parent)
    if (!selection) return
    const origin = typeof selection === "string" ? found.at : selection.origin
    const asked = { x: origin.x + by.x, y: origin.y + by.y }
    const at =
      leastPushReparent(ctx.catalog, page, selection, args.parent, asked) ||
      nearestReparent(ctx.catalog, page, selection, args.parent, asked)
    const parent = args.parent === PAGE_ITSELF ? null : args.parent
    if (items.length === 1) a.perform(ITEM_REPARENT.id, { item, parent, at: at || asked, crowd: "push" }, on)
    else if (at)
      a.perform(ITEM_MOVE.id, { items, parent, by: { x: at.x - origin.x, y: at.y - origin.y }, crowd: "push" }, on)
  },
  when: hasOpenedPage,
})

// アイテムの辺（角なら 2 つの辺）をつかんで、画面の上で動いた量だけ大きさを変える（ratio なら、角で幅と高さの比を保つ。base の place/size.ts の resizedBy）
export const PAPER_RESIZE = kit.defineCommand({
  id: "paper-resize",
  performs: [ITEM_RESIZE.id],
  permissionScope: "opened-page",
  title: "Resize item",
  run: (ctx, a, args: { item: string; edges: Edges; by: Point; ratio?: boolean }) => {
    const paper = areaOf(ctx.stage)
    if (!hasOpenedPage(ctx) || paper === NO_PAPER) return
    const page = ctx.page
    const found = findShape(page, args.item)
    if (found === NO_ITEM) return
    const placed = found.shape
    // ピクトの角は、ピクトの大きさを変える（枠の真ん中と、上かピクトの下の辺を保つ）
    if (args.edges.figure) {
      const next = figureStretched(ctx.catalog, placed, args.edges, toPaperDelta(ctx.stage, args.by), args.ratio)
      const fig = shapeFigureOf(ctx.catalog, next)
      if (next !== placed && fig !== NO_FIGURE)
        a.perform(
          ITEM_RESIZE.id,
          { item: placed.id, figureW: fig.rect.w, figureH: fig.rect.h, x: next.x, y: next.y },
          { page: page.id },
        )
      return
    }
    const to = stretchedBy(ctx.catalog, placed, args.edges, toPaperDelta(ctx.stage, args.by), paper, args.ratio)
    if (to !== CANNOT_RESIZE) a.perform(ITEM_RESIZE.id, { item: placed.id, ...to }, { page: page.id })
  },
  when: hasOpenedPage,
})

// 選んでいるアイテムを消すキー（Mac の delete キーは Backspace として届く）と、全部を選ぶキー
export const ITEM_KEYS = [
  kit.defineKey({ id: "paper-delete-delete", key: "Delete", command: PAPER_DELETE.id, scope: "stage" }),
  kit.defineKey({ id: "paper-delete-backspace", key: "Backspace", command: PAPER_DELETE.id, scope: "stage" }),
  kit.defineKey({ id: "paper-select-all-mod-a", key: "Mod+A", command: PAPER_SELECT_ALL.id, scope: "stage" }),
]
