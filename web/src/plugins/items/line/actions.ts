// 線のアクション: 線を引く・項目を変える・端をつなぎ替える。消すのは item-remove（形を消すと、つながる線も消える）

import { z } from "zod"
import { type CoreCatalog, connectorSchema, type ItemPage, pageItemsOf } from "../../../plugin-api"
import { CANNOT_PLACE, keepApart, mergedProps, nextItemId, portAreasOf } from "../../base"
import { connectable } from "./connect"
import { kit } from "./kit"
import { elbowAt, LINE, LinePatchSchema } from "./line"
import { canConnect, endsOnWithoutFigure, linesOf, lostParts, type PlacedLine, tidyLines } from "./placed"

// 置いた線のデータの形
const PlacedLineSchema = connectorSchema(LINE) as unknown as z.ZodType<PlacedLine>

// 線を今の形の位置で整えたもの: 手で直した途中の区間（via）が引けなければ消す（両端が固定でない・直線・形の位置で引けない）
const tidied = (catalog: CoreCatalog, page: ItemPage, line: PlacedLine): PlacedLine =>
  tidyLines([line], portAreasOf(catalog, page), elbowAt(catalog, page))[0] ?? line

// 手で直した途中の区間（via）が、今の形の位置で引けるか（無ければ引ける）
const viaDrawn = (catalog: CoreCatalog, page: ItemPage, line: PlacedLine): boolean =>
  !line.props.via || tidied(catalog, page, line).props.via !== undefined

// ページの線 line を置き換え（無ければ最後に足し）、線でつながった 2 つの形が間隔の下限より近ければ、stay の形（無ければ始点）はそのままでもう一方をどける
function withLine(
  catalog: CoreCatalog,
  page: ItemPage,
  line: PlacedLine,
  stay = line.from,
): ItemPage | typeof CANNOT_PLACE {
  const items = pageItemsOf(page)
  const next = items.some(i => i.id === line.id) ? items.map(i => (i.id === line.id ? line : i)) : [...items, line]
  return keepApart(catalog, { ...page, items: next }, stay, stay === line.from ? line.to : line.from)
}

// 線の端のつながる所（exitOn・enterOn・exitPart・enterPart）を書けない線を断る理由（書けるなら null）: ピクトを持たない形の端に exitOn を書いた・
// 自分に戻る線の両端で exitOn が違う・形に無い接点パートを書いた・接点パートと固定の位置かつながる所を同じ端に書いた
function endOnRefused(catalog: CoreCatalog, page: ItemPage, line: PlacedLine): string | null {
  const areas = portAreasOf(catalog, page)
  const without = endsOnWithoutFigure(line, areas)
  if (without.exit || without.enter)
    return `exitOn and enterOn are for an item with a picture, and ${without.exit ? line.from : line.to} has none`
  if (line.from === line.to && line.props.exitOn !== line.props.enterOn)
    return "a line looping back to its item ends both ends on the same: give exitOn and enterOn alike"
  const lost = lostParts(line, areas)
  if (lost.exit || lost.enter)
    return lost.exit
      ? `${line.from} has no row ${line.props.exitPart} for exitPart`
      : `${line.to} has no row ${line.props.enterPart} for enterPart`
  const { exitPart, exitAt, exitOn, enterPart, enterAt, enterOn } = line.props
  if (exitPart !== undefined && (exitAt !== undefined || exitOn !== undefined))
    return "exitPart is not given together with exitAt or exitOn"
  if (enterPart !== undefined && (enterAt !== undefined || enterOn !== undefined))
    return "enterPart is not given together with enterAt or enterOn"
  return null
}

// 形 from から to へ線を引く（同じ形なら自分に戻る線）。両端は同じページのつなげる形（箱・リスト。リストの行にはつながない）。
// 線を置けるタイプのページ（usesLines）だけ。同じ端の組（形と接点パート）には 1 本だけ（逆向きと、行の違う線は別に引ける）、自分に戻る線は何本でも。props は線の項目（書かなかった項目は既定）。
// 線でつながった 2 つの形は間隔の下限が広がる（32px、キャプションがあれば 40px）ので、近すぎれば終点の側をどける。どけられなければ断る
// 線のアクションは、線を置けるタイプについて来る
const ON_LINES = { items: [kit.name("connector-line")] }

export const LINE_CONNECT = kit.defineAction({
  id: "line-connect",
  attach: ON_LINES,
  aiDescription:
    "Draw a line from the item from to the item to (shapes that can be joined, on the same page; not a list's rows); from and to the same item draws a line looping back to it. Two items are joined by one line at most each way for the same rows (a line back the other way is a separate line; lines on different rows, with exitPart or enterPart, are separate lines too); an item may loop back to itself any number of times. route is straight or elbow (without it, the page's line-route setting, elbow by default); startHead and endHead put a shape on that end (arrow is a filled triangle); dash is solid or dashed. exitAt and enterAt fix where the line leaves from and enters to: a fraction (0 to 1) of the way clockwise round the item's edge from its top-left corner (an item with a picture apart from its caption: the picture's edge, or the whole item's with exitOn or enterOn whole); without them the line picks its ends. exitPart and enterPart end the line on a row of an item with rows (a class's attributes and operations, a table's columns; read_page shows their ids), on the row's side that faces the other end. via (elbow lines with both ends fixed) places the line's middle segments. Items joined by a line keep 32 pixels apart (40 when the line has a caption) instead of 8, also when they are placed, moved, changed or resized with @matomezu/paper:item-place, item-move, item-update and item-resize; if the two items are now too close, to is moved away. Returns the new line's id. read_page shows lines among a page's items.",
  title: "Connect items",
  target: "page",
  args: z.strictObject({
    from: z.string().min(1),
    to: z.string().min(1),
    props: LINE.props.optional(),
  }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    if (!connectable(ctx.catalog, page, args.from) || !connectable(ctx.catalog, page, args.to))
      return {
        declined: `${connectable(ctx.catalog, page, args.from) ? args.to : args.from} is not an item on the page that a line can join`,
      }
    if (!canConnect(linesOf(page), args.from, args.to, args.props ?? {}))
      return { declined: `a line from ${args.from} to ${args.to} with the same rows is there already` }
    const line = PlacedLineSchema.safeParse({
      id: nextItemId(page, ctx.newId),
      item: LINE.id,
      from: args.from,
      to: args.to,
      props: args.props ?? {},
    })
    const refusedOn = line.success ? endOnRefused(ctx.catalog, page, line.data) : null
    if (refusedOn) return { declined: refusedOn }
    if (!line.success || !viaDrawn(ctx.catalog, page, line.data))
      return {
        declined: !line.success
          ? "the props do not fit a line"
          : "via cannot be drawn: it needs an elbow line with both ends fixed (exitAt and enterAt) whose segments meet the items",
      }
    const next = withLine(ctx.catalog, page, line.data)
    return next !== CANNOT_PLACE
      ? { next, result: { line: line.data.id } }
      : { declined: `${args.to} is too close to ${args.from} and cannot be moved away` }
  },
})

// 線の項目を変える。props に書いた項目だけを変え、null を書いた項目は消す（既定に戻す）。
// 手で直した途中の区間（via）は、両端が固定で、引けるときだけ書ける（書いて引けなければ断る）。
// ほかの項目を変えて（直線にした・端を自由に戻した・端を別の辺へ動かした）今の via が引けなくなれば、via を消す。
// キャプションを付けて間隔の下限が広がれば、終点の側をどける
export const LINE_UPDATE = kit.defineAction({
  id: "line-update",
  attach: ON_LINES,
  aiDescription:
    "Change some props of a line. Props not given stay; a prop given as null is removed (back to its default). A caption that widens the gap moves the end item away.",
  title: "Update line",
  target: "page",
  args: z.strictObject({
    line: z.string().min(1),
    props: LinePatchSchema,
  }),
  permissionScope: { item: "line" },
  // 検索の置換は、キャプション（線の検索単位はキャプションだけ）を替える（base の検索）
  searchReplace: (line, { after }) => ({ line: line.id, props: { caption: after } }),
  run: (page, args, ctx) => {
    const now = linesOf(page).find(l => l.id === args.line)
    if (!now) return { declined: `there is no line ${args.line} on the page` }
    const line = PlacedLineSchema.safeParse({ ...now, props: mergedProps(now.props, args.props) })
    if (!line.success) return { declined: "the props would not fit a line" }
    const refusedOn = endOnRefused(ctx.catalog, page, line.data)
    if (refusedOn) return { declined: refusedOn }
    if (args.props.via != null && !viaDrawn(ctx.catalog, page, line.data))
      return {
        declined:
          "via cannot be drawn: it needs an elbow line with both ends fixed (exitAt and enterAt) whose segments meet the items",
      }
    const next = withLine(ctx.catalog, page, tidied(ctx.catalog, page, line.data))
    return next !== CANNOT_PLACE
      ? { next, result: {} }
      : { declined: `${now.to} is too close to ${now.from} and cannot be moved away` }
  },
})

// 線の端 end（始点 from か終点 to）を形 item へつなぎ替える。キャプション・端の形・線の種類・通り方はそのまま。
// 手で直した途中の区間とつなぎ替えた端の位置は捨て、自分に戻る線になる・でなくなるときは両端の位置を捨てる（意味が変わるため）。
// つなぎ替えた端のつながる所（exitOn・enterOn・exitPart・enterPart）も捨てる。props の exitAt・enterAt・exitOn・enterOn・exitPart・enterPart を書けば、その位置・所に固定する。つなぎ替えられる相手は線を引くときと同じ決まり（つなぎ替えた向きの線がほかに無い）。
// つなぎ替えた先の形はそのままで、近すぎればもう一方の形をどける
export const LINE_RECONNECT = kit.defineAction({
  id: "line-reconnect",
  attach: ON_LINES,
  aiDescription:
    "Move one end of a line (end is from or to) to another item on the page, keeping its caption, heads, style and route. Its hand-placed middle segments and the moved end's fixed place, exitOn or enterOn and exitPart or enterPart are dropped (both ends' when it becomes or stops being a loop); props.exitAt, enterAt, exitOn, enterOn, exitPart or enterPart fix them again. There must be no other line the same way between the item and the other end. If they are now too close, the other end's item is moved away.",
  title: "Reconnect line",
  target: "page",
  args: z.strictObject({
    line: z.string().min(1),
    end: z.enum(["from", "to"]),
    item: z.string().min(1),
    props: z
      .strictObject({
        exitAt: LINE.props.shape.exitAt,
        enterAt: LINE.props.shape.enterAt,
        exitOn: LINE.props.shape.exitOn,
        enterOn: LINE.props.shape.enterOn,
        exitPart: LINE.props.shape.exitPart,
        enterPart: LINE.props.shape.enterPart,
      })
      .optional(),
  }),
  permissionScope: { item: "line" },
  run: (page, args, ctx) => {
    const now = linesOf(page).find(l => l.id === args.line)
    if (!now || now[args.end] === args.item || !connectable(ctx.catalog, page, args.item))
      return {
        declined: !now
          ? `there is no line ${args.line} on the page`
          : now[args.end] === args.item
            ? `the ${args.end} end of line ${args.line} is on ${args.item} already`
            : `${args.item} is not an item on the page that a line can join`,
      }
    const moved = { ...now, [args.end]: args.item }
    const loopChanged = (now.from === now.to) !== (moved.from === moved.to)
    const { via: _, ...props } = now.props
    if (loopChanged || args.end === "from") {
      delete props.exitAt
      delete props.exitOn
      delete props.exitPart
    }
    if (loopChanged || args.end === "to") {
      delete props.enterAt
      delete props.enterOn
      delete props.enterPart
    }
    const line = PlacedLineSchema.safeParse({ ...moved, props: { ...props, ...args.props } })
    if (!line.success) return { declined: "the props do not fit a line" }
    if (
      !canConnect(
        linesOf(page).filter(l => l.id !== now.id),
        moved.from,
        moved.to,
        line.data.props,
      )
    )
      return { declined: `a line from ${moved.from} to ${moved.to} with the same rows is there already` }
    const refusedOn = endOnRefused(ctx.catalog, page, line.data)
    if (refusedOn) return { declined: refusedOn }
    const next = withLine(ctx.catalog, page, line.data, args.item)
    return next !== CANNOT_PLACE
      ? { next, result: {} }
      : {
          declined: `${args.end === "from" ? now.to : now.from} is too close to ${args.item} and cannot be moved away`,
        }
  },
})
