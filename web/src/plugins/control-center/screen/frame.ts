// コントロールセンターの枠（左の列・フッタフレーム）の出し方（見た目でない所で決める）: 画面の外へ退くかと、フッタフレームに描くフッタ

// 枠（左の列・フッタフレーム）が画面の外へ退くか。コンテンツエリアに出している画面がフッタフレームを出すか（定義の footer）と、画面いっぱいを使う名乗り（useControlCenterMaximized）から決める。
// 左の列は、画面いっぱいを使う間に退く。フッタフレームは、それに加えて、フッタフレームを出さない画面（書庫など）を出している間に退く。
// コンテンツエリアに出していない画面の名乗りは数えない（枠が隠した物を ControlCenterMaximizeScope で包む。ブラウザの戻るで画面が替わっても、枠が退いたまま戻れなくなるのを防ぐ）
export interface Retreat {
  left: boolean
  footer: boolean
}

export function retreatOf(hasFooter: boolean, maximized: boolean): Retreat {
  return { left: maximized, footer: maximized || !hasFooter }
}

// フッタフレームに描くフッタのウィジェットの id（無ければ NO_FOOTER）。出している画面が名指し、スロット footer-frames に置かれている物。
// 名指さない画面の間も、退いていく物が見えるように、前に描いたフッタ（before）を描いたままにする。最初から名指さない画面なら、スロットの並びの最初
export const NO_FOOTER = "none"
export function footerOf(named: string | undefined, placed: readonly string[], before: string): string {
  if (named !== undefined && placed.includes(named)) return named
  if (before !== NO_FOOTER && placed.includes(before)) return before
  return placed[0] ?? NO_FOOTER
}

// 画面が名指したフッタが、スロット footer-frames に置かれているか（置かれていなければ、フッタフレームを出さない画面と同じ）
export const namesPlacedFooter = (named: string | undefined, placed: readonly string[]): boolean =>
  named !== undefined && placed.includes(named)
