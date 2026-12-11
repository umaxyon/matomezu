// 描画シェイプのレイヤーの、なぞっている途中の見え方（ゴースト）: 文字枠は点線の四角、直線は線、自由な線はなぞった跡、矢印は引いた向き、ほかは置いたときと同じ見た目
import type { ItemId, Point } from "../../../../plugin-api"
import { useCoreCatalog } from "../../../../plugin-api/ui"
import {
  lineRuleOf,
  NOT_LINE,
  NOT_PLACED_ALONG,
  NOT_TEXT_ITEM,
  placedAlong,
  textItemRuleOf,
  writesText,
} from "../item-rules"
import { useSlideItemView } from "./item-view"
import styles from "./SlideLayer.module.css"

export function Ghost({ ghost, zoom }: { ghost: { item: ItemId; points: readonly Point[] }; zoom: number }) {
  const { item, points } = ghost
  const { View, tokens } = useSlideItemView(item)
  const catalog = useCoreCatalog()
  const a = points[0]
  const b = points.at(-1)
  if (!a || !b || points.length < 2) return null
  const stroke = { stroke: "var(--skin-accent)", strokeWidth: 2 / zoom, fill: "none", strokeDasharray: `${6 / zoom}` }
  const line = lineRuleOf(catalog, item)
  if (line !== NOT_LINE) {
    const at = line.drawn === "free" ? points : [a, b]
    return (
      <svg className={styles.ghost} aria-hidden="true" data-ghost>
        <polyline points={at.map(p => `${p.x},${p.y}`).join(" ")} {...stroke} />
      </svg>
    )
  }
  // 根元から先へ引いて置くアイテム（矢印）は、置いたときと同じく引いた向きに回して描く
  const along = placedAlong(catalog, item, a, b, true, 0)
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
  // 箱の無い文字枠は、空の字では何も描かないので点線の四角
  const text = textItemRuleOf(catalog, item)
  const unseen = text !== NOT_TEXT_ITEM && text.look({ text: "" }).box === undefined
  if (!unseen && View) {
    // その種類のビュー（項目は既定のまま。字を書くアイテムは空の字）。線の色はプラグインのテーマキーなので、その範囲 tokens の中に描く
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
    <svg className={styles.ghost} aria-hidden="true" data-ghost>
      <rect x={x} y={y} width={Math.abs(a.x - b.x)} height={Math.abs(a.y - b.y)} {...stroke} />
    </svg>
  )
}
