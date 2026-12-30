// 右クリックのメニュー。画面に出すのは 1 つだけで、どれを出すかは id、どこで開いたかは stage と screen（ダイアログと同じ決まり）、
// 何を右クリックしたかは target、どこに出すかは at（画面の座標）と opens（at から下へ開くか、上へ開くか）で決まる。
// メニューの id と受け取る物の型は core（catalog.ts の ContextMenuTable。プラグインが書き足す）、中身（コマンドの並び）は ui（UI マッピングの contextMenus）が持つ
import type { Point } from "../core/geom"

export interface OpenedContextMenu {
  id: string
  stage: string // 開いたステージ（ステージを持たないスクリーンから開いたら NO_STAGE）
  screen: string // 開いたスクリーン（ステージから開いたら、それを並べているスクリーン）
  target: unknown // 右クリックされた物。項目のコマンドに引数として渡す
  at: Point
  opens: MenuOpens
}

// メニューを開く向き: down は at を左上にして下へ、up は at を左下にして上へ（画面の下にあるボタンや行から開くとき）。どちらも、窓に入らない分だけずらす
export type MenuOpens = "down" | "up"
