// The ghost while placing a slide item: a text frame is a dashed rectangle, a straight line is a line, a free line is the traced path, a curve is the path so far, an arrow follows the drag, and other items look as they will when placed
import type { ItemId, Point } from "../../../../plugin-api"
import { useCoreCatalog } from "../../../../plugin-api/ui"
import { curveJoinOf, type PenPoint, paperPath } from "../curve"
import { lineRuleOf, NOT_LINE, NOT_PLACED_ALONG, NOT_TEXT_ITEM, textItemRuleOf, writesText } from "../item-rules"
import { drawnAlong } from "../layer"
import { CURVE } from "../slide"
import { useSlideItemView } from "./item-view"

const PAPER_GHOST = {
  position: "absolute",
  left: 0,
  top: 0,
  width: 1,
  height: 1,
  overflow: "visible",
  pointerEvents: "none",
} as const

export function Ghost({
  ghost,
  zoom,
}: {
  ghost: {
    item: ItemId
    points: readonly Point[]
    pen?: readonly PenPoint[]
    join?: "open" | "closed"
    hover?: Point | null
  }
  zoom: number
}) {
  const { item, points } = ghost
  const { View, tokens } = useSlideItemView(item)
  const catalog = useCoreCatalog()
  const a = points[0]
  const b = points.at(-1)
  const stroke = { stroke: "var(--skin-accent)", strokeWidth: 2 / zoom, fill: "none", strokeDasharray: `${6 / zoom}` }
  if (item === CURVE.id) {
    const pen = ghost.pen ?? []
    const d = paperPath(pen, ghost.join ?? curveJoinOf({}), ghost.hover ?? null)
    if (!d) return null
    return (
      <svg aria-hidden="true" data-ghost style={PAPER_GHOST}>
        <path d={d} {...stroke} />
        {pen.map((p, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: pen points have no id, and the index is the point's name while drawing
          <circle key={i} cx={p.at.x} cy={p.at.y} r={4 / zoom} fill="var(--skin-accent)" />
        ))}
      </svg>
    )
  }
  if (!a || !b || points.length < 2) return null
  const line = lineRuleOf(catalog, item)
  if (line !== NOT_LINE) {
    const at = line.drawn === "free" ? points : [a, b]
    return (
      <svg aria-hidden="true" data-ghost style={PAPER_GHOST}>
        <polyline points={at.map(p => `${p.x},${p.y}`).join(" ")} {...stroke} />
      </svg>
    )
  }
  const along = drawnAlong(catalog, item, a, b, zoom).along
  if (along !== NOT_PLACED_ALONG && View) {
    const { rect } = along
    return (
      <div
        style={{
          position: "absolute",
          left: rect.x,
          top: rect.y,
          width: rect.w,
          height: rect.h,
          transform: `rotate(${along.rotation}deg)`,
          pointerEvents: "none",
          ...tokens,
        }}
        data-ghost
      >
        <View id="" props={{ text: "" }} content={{}} zoom={zoom} hasChildren={false} size={{ w: rect.w, h: rect.h }} />
      </div>
    )
  }
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  const text = textItemRuleOf(catalog, item)
  const unseen = text !== NOT_TEXT_ITEM && text.look({ text: "" }).box === undefined
  if (!unseen && View) {
    return (
      <div style={{ position: "absolute", left: x, top: y, pointerEvents: "none", ...tokens }} data-ghost>
        <View
          id=""
          props={writesText(catalog, item) ? { text: "" } : {}}
          content={{}}
          zoom={zoom}
          hasChildren={false}
          size={{ w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }}
        />
      </div>
    )
  }
  return (
    <svg aria-hidden="true" data-ghost style={PAPER_GHOST}>
      <rect x={x} y={y} width={Math.abs(a.x - b.x)} height={Math.abs(a.y - b.y)} {...stroke} />
    </svg>
  )
}
