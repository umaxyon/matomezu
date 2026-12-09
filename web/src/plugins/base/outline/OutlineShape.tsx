// 輪郭（outline.ts の Outline）を SVG の図形で描く。塗りと線の色・太さは、外の svg か g の fill・stroke で決める
import type { Outline } from "./outline"

const pointsText = (o: Extract<Outline, { kind: "polygon" }>) => o.points.map(p => `${p.x},${p.y}`).join(" ")

export function OutlineShape({ outline: o }: { outline: Outline }) {
  if (o.kind === "polygon") return <polygon points={pointsText(o)} />
  if (o.kind === "rect") return <rect width={o.w} height={o.h} rx={o.rx} />
  return <ellipse cx={o.w / 2} cy={o.h / 2} rx={o.w / 2} ry={o.h / 2} />
}
