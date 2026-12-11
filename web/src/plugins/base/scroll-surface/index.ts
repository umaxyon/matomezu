// スクロールする所（scroll surface）: 紙を置かないプレゼンテーション（paper: false）のうち、定義に scrollSurface: true も書いた物は、
// 紙の代わりにビューのスクロールする所で、ミニマップと拡大縮小を使う。そのビューは、スクロールする所と、倍率を当てる中身の要素を
// useScrollSurface（surface.tsx）で知らせ、中身をステージの倍率で描く（ステージのずらす量は使わず、スクロールは自分で持つ）。
// ビューは測った広さと並びをステージのプラグイン状態に置き、コマンドとミニマップはそれを読んで、見せる所をプラグイン状態でビューに頼む（states.ts）。
// ビューがスクロールする所を見せない間（ペインを切り替えて隠したときなど）は知らせず、その間はミニマップと拡大縮小が出ない

import type { CoreCatalog } from "../../../core/core-catalog"
import { NO_STATE } from "../../../core/def/plugin-state"
import { NO_PAGE, NO_PAPER, NOTHING_OPENED, type Opened, openedPage } from "../../../core/stage"
import type { CommandActions, CommandContext } from "../../../store/commands/def"
import { fitZoomOf } from "./geometry"
import { SURFACE_ASK, SURFACE_SEEN } from "./states"

declare module "../../../core/catalog" {
  interface PresentationExtras {
    // 紙を置かない（paper: false）ビューが、スクロールする所でミニマップと拡大縮小を使うか（true だけ書ける。paper: false と一緒のときだけ効く）
    scrollSurface?: true
  }
}

export { keepPoint, type SurfaceLayout } from "./geometry"
export { SCROLL_SURFACE_STATES, SURFACE_ASK, SURFACE_SEEN } from "./states"

// 開いている物 opened を、スクロールする所で描いているか（ページを開き、紙を置かず、そのプレゼンテーションに scrollSurface の印があり、
// ビューがスクロールする所を知らせている（told。ステージに SURFACE_SEEN が置いてある））
export function scrollSurfaceOf(catalog: CoreCatalog, opened: Opened | typeof NOTHING_OPENED, told: boolean): boolean {
  if (!told || opened === NOTHING_OPENED) return false
  const o = openedPage(opened)
  if (o === NO_PAGE || o.paper !== NO_PAPER) return false
  const presentation = catalog.presentations.get(catalog.pageTypes.get(o.type)?.presentation ?? "")
  return presentation?.paper === false && presentation.scrollSurface === true
}

const FIT_PAD = 24 // 全体を収めるときに、中身の周りに残す見える所の余白（px。base/zoom と同じ）

// 倍率を zoom にして、中身の左上を出すようにビューに頼む（1 回のコマンドの書き込みにまとめる）
function zoomToStart(ctx: CommandContext, a: CommandActions, zoom: number): void {
  if (zoom !== ctx.stage.zoom) a.zoomStage(zoom)
  a.updatePluginState(SURFACE_ASK, () => ({ to: { x: 0, y: 0 } }))
}

// 初めの位置に戻す: 倍率 1 で、中身の左上を出す
export const resetSurface = (ctx: CommandContext, a: CommandActions): void => zoomToStart(ctx, a, 1)

// 全体を収める: 中身の全体が入る倍率（ZOOM_MIN より小さくしない）で、中身の左上を出す（入らなければ上の端から見せる。ビューがまだ測っていなければ何もしない）
export function fitSurface(ctx: CommandContext, a: CommandActions): void {
  const seen = ctx.pluginState(SURFACE_SEEN)
  if (seen !== NO_STATE) zoomToStart(ctx, a, fitZoomOf(ctx.stage.zoom, seen.layout, seen.size, FIT_PAD))
}
