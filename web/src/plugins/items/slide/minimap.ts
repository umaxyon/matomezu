// 描画シェイプのミニマップの絵を、形の角度（rotation）だけ、置いた四角の中心のまわりに回す。
// 四角と楕円の絵は向きを持てないので、回すときは多角形にする
import type { Point, Rect } from "../../../plugin-api"
import type { MinimapMark } from "../../base"
import { turnedAround } from "./rect"

const ELLIPSE_STEPS = 32 // 楕円を多角形にする点の数
const CORNER_STEPS = 4 // 丸い角 1 つを分ける数

// 角度の無い絵 marks を、角度 props.rotation の形の絵にする。rect は置いた四角（紙の座標。角度をかける前）
export function turnedMarks(
  { props }: { props: { rotation?: number | undefined } },
  rect: Rect,
  marks: readonly MinimapMark[],
): MinimapMark[] {
  const rotation = props.rotation ?? 0
  if (rotation % 360 === 0) return [...marks]
  return marks.map(m => ({
    kind: m.kind === "polyline" ? "polyline" : "polygon",
    points: turnedAround(rect, rotation, pointsOf(m)),
  }))
}

function pointsOf(m: MinimapMark): readonly Point[] {
  switch (m.kind) {
    case "rect":
      return rectPoints(m, Math.min(m.rx ?? 0, m.w / 2, m.h / 2))
    case "ellipse":
      return arcPoints({ x: m.x + m.w / 2, y: m.y + m.h / 2 }, m.w / 2, m.h / 2, 0, 360, ELLIPSE_STEPS).slice(1)
    case "polygon":
    case "polyline":
      return m.points
  }
}

// 四角の点（左上から時計回り）。r は角の丸み（0 なら四隅だけ）
function rectPoints({ x, y, w, h }: Rect, r: number): Point[] {
  const [right, bottom] = [x + w, y + h]
  if (r <= 0) {
    return [
      { x, y },
      { x: right, y },
      { x: right, y: bottom },
      { x, y: bottom },
    ]
  }
  return [
    ...arcPoints({ x: x + r, y: y + r }, r, r, 180, 270, CORNER_STEPS),
    ...arcPoints({ x: right - r, y: y + r }, r, r, 270, 360, CORNER_STEPS),
    ...arcPoints({ x: right - r, y: bottom - r }, r, r, 0, 90, CORNER_STEPS),
    ...arcPoints({ x: x + r, y: bottom - r }, r, r, 90, 180, CORNER_STEPS),
  ]
}

// 中心 c・半径 rx と ry の弧を、from 度から to 度まで steps に分けた点（両端も入れる）
function arcPoints(c: Point, rx: number, ry: number, from: number, to: number, steps: number): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180
    return { x: c.x + rx * Math.cos(a), y: c.y + ry * Math.sin(a) }
  })
}
