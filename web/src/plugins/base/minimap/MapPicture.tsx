// ミニマップの絵の枠: 広さ area（紙か、スクロールする所の中身）を倍率 scale で縮めて描き、絵 marks と見えている範囲 seen の四角を重ねる。
// 押す・動かす・離すは、受け取った関数に、押した所（area の座標）を渡す。ホイールは枠 wheel（ref）が受ける。紙の色と絵の色は vars（ページのテーマの値）で描く
import { type CSSProperties, memo, type PointerEvent } from "react"
import type { Point, Rect, Size } from "../../../core/geom"
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import styles from "./MinimapView.module.css"
import type { MinimapMark } from "./marks"

export interface MapPointer {
  down(e: PointerEvent<SVGSVGElement>, at: Point): void
  move(e: PointerEvent<SVGSVGElement>, at: Point): void
  up(e: PointerEvent<SVGSVGElement>): void
}

export function MapPicture({
  area,
  scale,
  marks,
  seen,
  pointer,
  wheel,
  vars,
  className,
}: {
  area: Size
  scale: number
  marks: readonly MinimapMark[]
  seen: Rect | null
  pointer: MapPointer
  wheel: (el: HTMLElement | null) => void
  vars: CSSProperties | undefined
  className?: string
}) {
  const t = useMessages(kit)
  // 押した所（area の座標）
  const at = (e: PointerEvent<SVGSVGElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }
  }
  const line = 1 / scale // 画面で 1px の線
  return (
    <div ref={wheel} className={className ?? styles.minimap} style={vars}>
      <svg
        className={styles.map}
        role="img"
        aria-label={t("Minimap")}
        width={Math.round(area.w * scale)}
        height={Math.round(area.h * scale)}
        viewBox={`0 0 ${area.w} ${area.h}`}
        onPointerDown={e => pointer.down(e, at(e))}
        onPointerMove={e => pointer.move(e, at(e))}
        onPointerUp={pointer.up}
        onPointerCancel={pointer.up}
      >
        <rect className={styles.paper} x={0} y={0} width={area.w} height={area.h} />
        {marks.map((m, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 絵は描くたびに作り直し、順番だけが手がかり
          <Mark key={i} mark={m} />
        ))}
        {seen && (
          <rect
            className={styles.seen}
            x={seen.x + line / 2}
            y={seen.y + line / 2}
            width={Math.max(0, seen.w - line)}
            height={Math.max(0, seen.h - line)}
            data-minimap-seen=""
          />
        )}
      </svg>
    </div>
  )
}

// 絵 1 つ。絵が変わらなければ描き直さない（見えている範囲の四角が動いただけでは描き直さない）
const Mark = memo(function Mark({ mark: m }: { mark: MinimapMark }) {
  const pts = (list: readonly Point[]) => list.map(p => `${p.x},${p.y}`).join(" ")
  switch (m.kind) {
    case "rect":
      return <rect className={styles.shape} x={m.x} y={m.y} width={m.w} height={m.h} rx={m.rx} />
    case "ellipse":
      return <ellipse className={styles.shape} cx={m.x + m.w / 2} cy={m.y + m.h / 2} rx={m.w / 2} ry={m.h / 2} />
    case "polygon":
      return <polygon className={styles.shape} points={pts(m.points)} />
    case "polyline":
      return <polyline className={styles.line} points={pts(m.points)} />
  }
})
