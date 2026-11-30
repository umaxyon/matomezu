// アバターの切り抜き: 正方形の枠（一辺 view px）に、画像を縦横比を保って収めて描き、その上の丸（中心 cx・cy と半径 r。どれも枠の上の px）で切り抜く所を決める。
// 丸はいつも画像の中に収まる。中をドラッグすると動き、縁をドラッグすると大きさが変わる。切り抜いた所は、画像の px の正方形（cropSource）で答える

export interface CropImage {
  width: number // 画像の幅（px）
  height: number // 画像の高さ（px）
}

export interface Crop {
  view: number // 枠の一辺（px）
  image: CropImage
  cx: number
  cy: number
  r: number
}

// 丸の半径の下限（枠の上の px。画像がそれより小さければ、画像に収まる大きさ）
export const MIN_RADIUS = 12
// 縁をつかめる、縁からの距離（枠の上の px）
export const EDGE_GRAB = 8

// 画像を枠に収めて描く所（枠の上の px）
export function imageRect(view: number, image: CropImage): { x: number; y: number; w: number; h: number } {
  const scale = view / Math.max(image.width, image.height)
  const w = image.width * scale
  const h = image.height * scale
  return { x: (view - w) / 2, y: (view - h) / 2, w, h }
}

// 初めの丸: 画像の真ん中の、画像に収まるいちばん大きな丸
export function cropStart(view: number, image: CropImage): Crop {
  const rect = imageRect(view, image)
  return { view, image, cx: view / 2, cy: view / 2, r: Math.min(rect.w, rect.h) / 2 }
}

// 丸を画像の中に収める（半径を先に、そのあと中心を）
function fitted(crop: Crop): Crop {
  const rect = imageRect(crop.view, crop.image)
  const most = Math.min(rect.w, rect.h) / 2
  const r = Math.min(most, Math.max(Math.min(MIN_RADIUS, most), crop.r))
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  return {
    ...crop,
    r,
    cx: clamp(crop.cx, rect.x + r, rect.x + rect.w - r),
    cy: clamp(crop.cy, rect.y + r, rect.y + rect.h - r),
  }
}

// 丸を dx・dy だけ動かす（画像からはみ出す分は止める）
export const cropMoved = (crop: Crop, dx: number, dy: number): Crop =>
  fitted({ ...crop, cx: crop.cx + dx, cy: crop.cy + dy })

// 縁を枠の上の点 (x, y) まで引いた丸（中心からの距離を半径にする。画像からはみ出すなら、中心をずらして収める）
export const cropResized = (crop: Crop, x: number, y: number): Crop =>
  fitted({ ...crop, r: Math.hypot(x - crop.cx, y - crop.cy) })

// 枠の上の点 (x, y) を押したときにつかむ物: 縁（edge）・中（inside）・どちらでもない（none）
export function cropGrab(crop: Crop, x: number, y: number): "edge" | "inside" | "none" {
  const d = Math.hypot(x - crop.cx, y - crop.cy)
  if (Math.abs(d - crop.r) <= EDGE_GRAB) return "edge"
  return d < crop.r ? "inside" : "none"
}

// 丸に外接する正方形の、画像の px での所
export function cropSource(crop: Crop): { x: number; y: number; size: number } {
  const rect = imageRect(crop.view, crop.image)
  const scale = crop.image.width / rect.w
  return { x: (crop.cx - crop.r - rect.x) * scale, y: (crop.cy - crop.r - rect.y) * scale, size: 2 * crop.r * scale }
}
