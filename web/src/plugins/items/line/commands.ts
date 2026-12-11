// 線のコマンド: 形の〇から引いて離したときに線を引く（ラインビューから呼ぶ）、線の編集のダイアログを開く（線のダブルクリックと右クリックのメニュー）、線の端をほかの形の上で離したときにつなぎ替える

import { NO_PAPER, type Point } from "../../../plugin-api"
import { amongSelected, hasOpenedPage, portAreasOf } from "../../base"
import { LINE_CONNECT, LINE_RECONNECT, LINE_UPDATE } from "./actions"
import { drawnLineProps, loopEndsNear, nearestEnd } from "./connect"
import { kit } from "./kit"
import { elbowAt, LINE_EDIT_DIALOG } from "./line"
import { dropPart, partKey } from "./part-ends"
import { areaOn, dropOn, endOnProps, linesOf } from "./placed"
import type { Side } from "./route-shape"

// 形 from の side の辺の〇から引き、形 to の上の at（表示領域の左上からの画面の座標）で離したときに線を引く（connect.ts の drawnLineProps の端と矢印）。
// 引けない相手なら何もしない
export const LINE_DRAW = kit.defineCommand({
  id: "line-draw",
  performs: [LINE_CONNECT.id],
  permissionScope: "opened-page",
  title: "Connect items",
  run: (ctx, a, args: { from: string; side: Side; to: string; at: Point }) => {
    const drop = ctx.toPaper(args.at)
    if (!hasOpenedPage(ctx) || drop === NO_PAPER) return
    const page = ctx.page
    const rects = portAreasOf(ctx.catalog, page)
    const props = drawnLineProps(page, rects, elbowAt(ctx.catalog, page), args.from, args.side, args.to, drop)
    if (props) a.perform(LINE_CONNECT.id, { from: args.from, to: args.to, props }, { page: page.id })
  },
  when: hasOpenedPage,
})

// 線の編集のダイアログを開く。右クリックのメニューでは「設定」として出す（いくつか選んだ中の線を右クリックしたなら、メニューは選んだ物全部に向けるので出さない）
export const LINE_EDIT = kit.defineCommand({
  id: "line-edit",
  performs: [LINE_UPDATE.id],
  permissionScope: "opened-page",
  title: "Settings…",
  run: (ctx, a, { item }: { item: string }) => {
    if (hasOpenedPage(ctx)) a.openDialog(LINE_EDIT_DIALOG.id, { page: ctx.page.id, item })
  },
  when: hasOpenedPage,
  accepts: (ctx, { item }) => !amongSelected(ctx.stage.selection, item),
})

// 線 line の端 end（始点 from か終点 to）を運んで、形 item の上の at（表示領域の左上からの画面の座標）で離したときに、つなぎ替える（アクション line-reconnect）。
// つなぎ替えた端は、離した所に一番近いふちの点に固定する。自分に戻る線になるなら、離した所に近い角が自動の角と違って空いていればその角に固定する
export const LINE_RECONNECT_DROP = kit.defineCommand({
  id: "line-drop",
  performs: [LINE_RECONNECT.id],
  permissionScope: "opened-page",
  title: "Reconnect line",
  run: (ctx, a, args: { line: string; end: "from" | "to"; item: string; at: Point }) => {
    if (!hasOpenedPage(ctx)) return
    const page = ctx.page
    const line = linesOf(page).find(l => l.id === args.line)
    const drop = ctx.toPaper(args.at)
    if (!line || drop === NO_PAPER) return
    const rects = portAreasOf(ctx.catalog, page)
    // ピクトを持つ形は、落とした所でピクトか形の全体を決める（自分に戻る線は両端とも同じ方）
    const on = dropOn(rects, args.item, drop)
    const to = areaOn(rects, args.item, on)
    const other = args.end === "from" ? line.to : line.from
    if (!to) return
    // 接点パートを持つ形では、離した所の中身につなぐ
    const part = dropPart(rects, args.item, drop)
    const props =
      part !== undefined
        ? { [partKey(args.end === "from" ? "exit" : "enter")]: part }
        : args.item === other
          ? (loopEndsNear(page, rects, elbowAt(ctx.catalog, page), args.item, drop, line.id) ?? undefined)
          : args.end === "from"
            ? { exitAt: nearestEnd(to, drop), ...endOnProps(on, undefined) }
            : { enterAt: nearestEnd(to, drop), ...endOnProps(undefined, on) }
    a.perform(
      LINE_RECONNECT.id,
      { line: line.id, end: args.end, item: args.item, ...(props ? { props } : {}) },
      { page: page.id },
    )
  },
  when: hasOpenedPage,
})
