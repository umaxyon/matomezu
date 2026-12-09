import type { Point, Size } from "../../../plugin-api"

// 吹き出しの尾: 大きさ size の本体（左上が 0,0）から、本体の外の点 tip へ伸ばす三角（tip が本体の中なら空）。
// 付け根は tip にいちばん近い辺に置き、幅は width（辺の端から corner だけ空ける）。付け根の 2 点は本体の中へ depth だけ入れた点で閉じる
// （本体の枠と重ねて描いたとき、付け根の所で本体の枠を消し、本体の中の尾の枠を消すため）。点は tip・付け根・中の 2 点・付け根の順
export function calloutTail(size: Size, tip: Point, width: number, corner: number, depth: number): Point[] {
  const { w, h } = size
  if (tip.x >= 0 && tip.x <= w && tip.y >= 0 && tip.y <= h) return []
  const dx = w > 0 ? (tip.x - w / 2) / w : 0
  const dy = h > 0 ? (tip.y - h / 2) / h : 0
  const across = Math.abs(dx) > Math.abs(dy) // 左か右の辺
  const length = across ? h : w
  const half = Math.min(width, length / 2) / 2
  const low = Math.min(corner + half, length / 2)
  const along = Math.min(Math.max(across ? tip.y : tip.x, low), length - low)
  const edge = across ? (dx < 0 ? 0 : w) : dy < 0 ? 0 : h
  const inward = edge === 0 ? depth : -depth
  const at = (a: number, e: number): Point => (across ? { x: e, y: a } : { x: a, y: e })
  return [
    tip,
    at(along - half, edge),
    at(along - half, edge + inward),
    at(along + half, edge + inward),
    at(along + half, edge),
  ]
}

// 尾と本体の線を分ける mask の範囲: 本体（大きさ size、左上が 0,0）と尾の点 points を囲み、太さ strokeWidth の線が収まるだけ広げる。
// 線は中心から両側へ半分ずつ描くが、尾の先の尖った角は線の外へ出るので、太さの 2 倍と 1px を空ける。範囲の外に出た線はそこで切れる
export function tailMaskRegion(size: Size, points: readonly Point[], strokeWidth: number) {
  const xs = [0, size.w, ...points.map(p => p.x)]
  const ys = [0, size.h, ...points.map(p => p.y)]
  const margin = strokeWidth * 2 + 1
  const x = Math.min(...xs) - margin
  const y = Math.min(...ys) - margin
  return { x, y, width: Math.max(...xs) + margin - x, height: Math.max(...ys) + margin - y }
}
