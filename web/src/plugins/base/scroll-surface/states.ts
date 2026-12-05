// スクロールする所のプラグイン状態の宣言（ステージごと）: ビューが測って知らせる、中身の広さと今の並び（SURFACE_SEEN）と、
// コマンドやミニマップがビューに頼む、見える所の左上に出す中身の点（SURFACE_ASK）。どちらも画面の場所に入れない
import type { Point, Size } from "../../../core/geom"
import { kit } from "../kit"
import type { SurfaceLayout } from "./geometry"

// 中身の広さ size（倍率を当てる前の px）と、スクロールする所の今の並び layout
export interface SurfaceSeen {
  size: Size
  layout: SurfaceLayout
}

// 中身の点 to を見える所の左上に出す頼み（頼むたびに新しい値を置く。倍率も変えるときは、変えたあとの並びで出す）
export interface SurfaceAsk {
  to: Point
}

export const SURFACE_SEEN = kit.definePluginStateOf<SurfaceSeen>()({ id: "scroll-surface-seen", scope: "stage" })
export const SURFACE_ASK = kit.definePluginStateOf<SurfaceAsk>()({ id: "scroll-surface-ask", scope: "stage" })

export const SCROLL_SURFACE_STATES = [SURFACE_SEEN, SURFACE_ASK] as const
