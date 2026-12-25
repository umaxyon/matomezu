// 窓の上に重ねる物（ポップオーバー・右クリックのメニューなど）を描く所: 元の要素がモーダルのダイアログの中なら、そのダイアログ（外に出すとダイアログの下に隠れて押せない）。
// 描く所が transform・translate などを持つと、窓に固定して置く物（position: fixed）はそこを基準に置かれるので、その原点を測って引く
import { useLayoutEffect, useState } from "react"

// 要素 el の上に重ねる物を描く所
export const layerOf = (el: Element): Element => el.closest("dialog") ?? document.body

// 幕（dialog-host/CutoutModal）の印。幕は後ろの物を見せるだけなので、その中に重ねて描く先に選ばない
export const CUTOUT_MARK = "data-cutout"

// 幕が、周りに空けずに縁のとおりに囲む要素の印（窓を分ける区画。空けると、枠が隣の区画にはみ出す）
export const CUTOUT_SNUG_MARK = "data-cutout-snug"

// 開いているモーダルのダイアログのうち、いちばん上の物（幕は除く。文書の並びで最後の物。無ければ null）。モーダルの間は外を押せないので、そこで開く物はその中に描く
export function topModal(): HTMLDialogElement | null {
  const modals = [...document.querySelectorAll("dialog")].filter(
    d => d.open && isModal(d) && !d.hasAttribute(CUTOUT_MARK),
  )
  return modals.at(-1) ?? null
}

// 要素 el が、開いているモーダルのダイアログか（:modal を読めないブラウザでは、モーダルでないと見る）
export function isModal(el: Element): boolean {
  try {
    return el instanceof HTMLDialogElement && el.matches(":modal")
  } catch {
    return false
  }
}

// 重ねて描く所 layer の中で、窓に固定して置く物の原点の、窓の上の位置
function layerOrigin(layer: Element): { x: number; y: number } {
  const probe = document.createElement("div")
  probe.style.cssText = "position: fixed; left: 0; top: 0; width: 0; height: 0; visibility: hidden"
  layer.appendChild(probe)
  const r = probe.getBoundingClientRect()
  probe.remove()
  return { x: r.left, y: r.top }
}

// layerOrigin を、描いたあとに測って持つ
export function useLayerOrigin(layer: Element): { x: number; y: number } {
  const [origin, setOrigin] = useState({ x: 0, y: 0 })
  useLayoutEffect(() => {
    const next = layerOrigin(layer)
    setOrigin(now => (now.x === next.x && now.y === next.y ? now : next))
  })
  return origin
}
