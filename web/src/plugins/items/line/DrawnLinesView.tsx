// 描く線（drawn.ts の DrawnLine）のビュー: 形より手前に、線（見える線・端の形・破線）とキャプションの札を描く（選んだ線はほかの線より手前）。道筋は drawLines（drawn.ts）が決めたものを描くだけ。
// 線を選べるのは選択の道具のときだけで、線の上（見える線より太い透明な当たり）を押すと線を選び、ダブルクリックで編集のダイアログ、右クリックで線のメニューを開く。
// ほかのときは、線はポインタを受けず、下の形と紙に届く。
// 1 本だけ選んでいる線（editing）には、両端をつまむ丸と、折れ線の途中の区間をつまむ透明な線を出す（区間は向きに合わせて左右か上下に動かす）。
// キャプションの札は選べるときに押せ、押すと線を選んでドラッグを始める。端が吸い付いた点（snap）には輪を出す。
// 線は 1 本ごとに、描く値（点の並び・端の形・キャプションなど）と選び方が変わったときだけ描き直す
import { createContext, type MouseEvent, memo, type PointerEvent, useContext } from "react"
import type { Point } from "../../../plugin-api"
import { RichString, type SearchLit, useAnchorRef, useAnchorShapeRef, useStableHandlers } from "../../base/ui"
import styles from "./DrawnLinesView.module.css"
import type { DrawnLine } from "./drawn"

const pointsAttr = (pts: readonly Point[]) =>
  pts.map(({ x, y }) => `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`).join(" ")

type Handlers = {
  pointerDown(e: PointerEvent<SVGGElement>, id: string): void
  doubleClick(id: string): void
  contextMenu(e: MouseEvent<SVGGElement>, id: string): void
  via(e: PointerEvent<Element>, id: string, index: number): void
  end(e: PointerEvent<Element>, id: string, end: "from" | "to"): void
  caption(e: PointerEvent<Element>, id: string): void
  move(e: PointerEvent<Element>): void
  up(e: PointerEvent<Element>): void
  cancel(e: PointerEvent<Element>): void
}
// 線 1 本が受け口を読む所（DrawnLinesView が同じ物のまま渡す）
const HandlersContext = createContext<Handlers | null>(null)

interface Props {
  lines: readonly DrawnLine[]
  selection: readonly string[]
  selectable: boolean // 選択の道具で、置こうとしていないとき
  onPointerDown(e: PointerEvent<SVGGElement>, id: string): void
  onDoubleClick(id: string): void
  onContextMenu(e: MouseEvent<SVGGElement>, id: string): void
  litOf: (line: string) => SearchLit // 線の検索の当たりの光り方（キャプションに枠を付ける）
  editing: string | null // つまむ印を出す線
  snap: Point | null
  drag: {
    via(e: PointerEvent<Element>, id: string, index: number): void
    end(e: PointerEvent<Element>, id: string, end: "from" | "to"): void
    caption(e: PointerEvent<Element>, id: string): void
    move(e: PointerEvent<Element>): void
    up(e: PointerEvent<Element>): void
    cancel(e: PointerEvent<Element>): void
  }
}

export function DrawnLinesView({
  lines,
  selection,
  litOf,
  selectable,
  onPointerDown,
  onDoubleClick,
  onContextMenu,
  editing,
  snap,
  drag,
}: Props) {
  const handlers = useStableHandlers<Handlers>({
    pointerDown: onPointerDown,
    doubleClick: onDoubleClick,
    contextMenu: onContextMenu,
    via: drag.via,
    end: drag.end,
    caption: drag.caption,
    move: drag.move,
    up: drag.up,
    cancel: drag.cancel,
  })
  // 選んだ線は、ほかの線に隠れないよう手前（後ろの順）に描く
  const ordered = [...lines.filter(l => !selection.includes(l.id)), ...lines.filter(l => selection.includes(l.id))]
  return (
    <HandlersContext.Provider value={handlers}>
      <svg className={styles.lines} data-selectable={selectable} aria-hidden="true">
        {ordered.map(l => (
          <Line key={l.id} line={l} selected={selection.includes(l.id)} lit={litOf(l.id)} editing={editing === l.id} />
        ))}
        {snap && <circle className={styles.snap} cx={snap.x} cy={snap.y} r={9} />}
      </svg>
    </HandlersContext.Provider>
  )
}

const samePoints = (a: readonly Point[], b: readonly Point[]) =>
  a === b || (a.length === b.length && a.every((p, i) => p.x === b[i]?.x && p.y === b[i]?.y))
// 線 1 本の描く値が同じか（描くのに使う物だけを比べる）
function sameLine(a: DrawnLine, b: DrawnLine): boolean {
  if (a === b) return true
  const ca = a.caption
  const cb = b.caption
  return (
    a.id === b.id &&
    a.dashed === b.dashed &&
    a.heads.fill === b.heads.fill &&
    a.heads.stroke === b.heads.stroke &&
    samePoints(a.points, b.points) &&
    samePoints(a.shown, b.shown) &&
    (ca === cb ||
      (!!ca &&
        !!cb &&
        ca.text === cb.text &&
        ca.box.x === cb.box.x &&
        ca.box.y === cb.box.y &&
        ca.box.w === cb.box.w &&
        ca.box.h === cb.box.h)) &&
    a.segments.length === b.segments.length &&
    a.segments.every((s, i) => s.index === b.segments[i]?.index && s.axis === b.segments[i]?.axis)
  )
}

interface LineProps {
  line: DrawnLine
  selected: boolean
  lit: SearchLit // 検索の当たりの光り方
  editing: boolean // つまむ印を出すか
}

const Line = memo(
  function Line({ line: l, selected, lit, editing }: LineProps) {
    const h = useContext(HandlersContext) as Handlers
    const follow = { onPointerMove: h.move, onPointerUp: h.up, onPointerCancel: h.cancel }
    const anchor = useAnchorRef() // 線にアンカーを付ける（そばにスタンドを立てられる）
    const shape = useAnchorShapeRef() // 見える線を、その線の形として知らせる（スタンドの鳥などが線に沿える）
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: 線を選ぶのはポインタの操作で、キーの操作は選んだあとのコマンドが受ける
      <g
        ref={anchor(l.id)}
        data-item={l.id}
        className={styles.line}
        data-selected={selected}
        onPointerDown={e => h.pointerDown(e, l.id)}
        onDoubleClick={() => h.doubleClick(l.id)}
        onContextMenu={e => h.contextMenu(e, l.id)}
      >
        <polyline ref={shape(l.id)} className={styles.stroke} data-dashed={l.dashed} points={pointsAttr(l.shown)} />
        {l.heads.fill && <path className={styles.fill} d={l.heads.fill} />}
        {l.heads.stroke && <path className={styles.headStroke} d={l.heads.stroke} />}
        <polyline className={styles.hit} points={pointsAttr(l.points)} />
        {l.caption && (
          <foreignObject
            className={styles.label}
            x={l.caption.box.x}
            y={l.caption.box.y}
            width={l.caption.box.w}
            height={l.caption.box.h}
          >
            <div className={styles.labelBox}>
              <span data-search={lit} onPointerDown={e => h.caption(e, l.id)} {...follow}>
                <RichString text={l.caption.text} />
              </span>
            </div>
          </foreignObject>
        )}
        {editing &&
          l.segments.map(seg => {
            const p = l.points[seg.index + 1]
            const q = l.points[seg.index + 2]
            return (
              p &&
              q && (
                <line
                  key={seg.index}
                  className={styles.bend}
                  data-axis={seg.axis}
                  x1={p.x}
                  y1={p.y}
                  x2={q.x}
                  y2={q.y}
                  onPointerDown={e => h.via(e, l.id, seg.index)}
                  {...follow}
                />
              )
            )
          })}
        {editing &&
          (["from", "to"] as const).map(end => {
            const { x, y } = (end === "from" ? l.points[0] : l.points[l.points.length - 1]) as Point
            return (
              <circle
                key={end}
                className={styles.end}
                data-end={end}
                cx={x}
                cy={y}
                r={5}
                onPointerDown={e => h.end(e, l.id, end)}
                {...follow}
              />
            )
          })}
      </g>
    )
  },
  (a, b) => a.selected === b.selected && a.lit === b.lit && a.editing === b.editing && sameLine(a.line, b.line),
)
