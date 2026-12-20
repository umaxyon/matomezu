// スクリーンの定義の viewsInside（base が拡張ポイントに書き足したフィールド）: 中に描く画面ごとに、その画面を出す自分のプラグイン状態（画面の場所に入れる宣言）の id と値を名乗る。
// 鍵は、base のスクリーンの定義の id（郵便箱の画面・書庫の画面など）か、スクリーンの定義の無い画面に付けた自分の名前の id（コントロールセンターのプロジェクトの画面など。どのスクリーンの定義の id とも同じにしない）。
// どちらの鍵も、ツアースポットの view が名指すと、ツアーがその宣言に値を入れて画面を出す（tour-run/tour-screen.tsx）。
// base のスクリーンの定義の id の鍵は、開くコマンドとも結ぶ: 書いたスクリーンからその base のスクリーンを開くと、新しく開かずに、開く側のフックがその宣言に値を入れ、開くコマンドはそのスクリーンの中の画面に対して行う。
// ほかのスクリーンからその base のスクリーンを新しく開くとき、宣言の値が中に描く値なら、開く側のフックが同じ同期の処理の中で away の値に替える（ブラウザの履歴は 1 つ）
import type { CoreCatalog } from "../../../core/core-catalog"

export interface ViewInside {
  readonly state: string // 画面の場所に入れるプラグイン状態の宣言の id（スクリーンの持ち主の物）
  readonly value: unknown // その画面を出すときの値
  // その base のスクリーンを新しく開くとき（中に描いていないスクリーンから開くとき）、中の画面をほかの画面に替える値（無ければ替えない）。
  // 開く側のフックが、宣言の値が value なら、新しく開くのと同じ同期の処理の中で入れる（ブラウザの履歴は 1 つ）。開くコマンドと結ばない鍵には書かない
  readonly away?: unknown
}

declare module "../../../core/catalog" {
  interface ScreenExtras<P = unknown> {
    // 鍵は、base のスクリーンの定義の id か、スクリーンの定義の無い画面に付けた自分の名前の id
    viewsInside?: { readonly [view: string]: ViewInside }
  }
}

// 定義 screenDef のスクリーンが、画面 view（base のスクリーンの定義の id か、スクリーンが名乗った画面の id）を中に描いているなら、それを出す宣言と値（描いていなければ undefined）
export const viewInsideOf = (
  catalog: Pick<CoreCatalog, "screens">,
  screenDef: string,
  view: string,
): ViewInside | undefined => catalog.screens.get(screenDef)?.viewsInside?.[view]
