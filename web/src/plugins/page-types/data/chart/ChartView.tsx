// グラフのビュー: 棒・折れ線（cartesian.ts）・円（pie.ts）・散布図（scatter.ts）・レーダー（radar.ts）を、計算した寸法のとおりに SVG で描く。
// 系列の色はテーマキー data-series-1〜8、軸と凡例の文字は data-axis、目盛りの線は data-grid。文字は系列の色で塗らない。
// 棒と折れ線は、項目の文字を傾けて描け、選んでいる間は項目の文字の領域のつまみを出す（LabelGrip）。
// 棒・扇・点にポインタを乗せると、その値を小さな吹き出しで出す。軸が足りない・円にできない値・レーダーにできない行の数のときは、真ん中に理由を出す。
// 動き（motion.ts）は、きっかけ（motion）が来るたびにグラフを描き直して動かし直す。動き方と棒の角の丸みは、テーマキーの値を描いた要素から読む
import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import type { Size } from "../../../../plugin-api"
import { useMessages } from "../../../../plugin-api/ui"
import { EmojiSvgText, EmojiText } from "../../../base/ui"
import type { Table } from "../dataset/table"
import { kit } from "../kit"
import styles from "./ChartView.module.css"
import { barPath, type CartesianLayout, CHART_LOOK, cartesianLayout } from "./cartesian"
import { CHART_VIEW_TITLES, type ChartProps } from "./chart"
import { LabelGrip } from "./LabelGrip"
import { type ChartMotions, chartMotions, cssPx, type MotionTrigger } from "./motion"
import { type PieLayout, pieLayout } from "./pie"
import { type RadarLayout, radarLayout } from "./radar"
import { type ScatterLayout, scatterLayout } from "./scatter"
import { cartesianTip, pieTip, radarTip, scatterTip, seriesNames, type TipContent } from "./tips"

const L = CHART_LOOK
const color = (i: number) => `var(--data-series-${(i % 8) + 1})`

// テーマキーから読む描き方: 印ごとの動き方と、棒の先の角の丸み（px）
interface ChartLook {
  motions: ChartMotions
  radius: number
}
const NO_LOOK: ChartLook = {
  motions: { bar: "none", line: "none", dot: "none", pie: "none", radar: "none" },
  radius: 4,
}

// 要素 ref に効いているテーマキーの値から描き方を読む（テーマが変われば読み直す）
function useChartLook(ref: RefObject<HTMLElement | null>): ChartLook {
  const [look, setLook] = useState(NO_LOOK)
  useLayoutEffect(() => {
    if (!ref.current) return
    const css = getComputedStyle(ref.current)
    const read = (token: string) => css.getPropertyValue(`--${token}`)
    const next = { motions: chartMotions(read), radius: cssPx(read("data-bar-radius"), NO_LOOK.radius) }
    setLook(now => (JSON.stringify(now) === JSON.stringify(next) ? now : next))
  })
  return look
}

// 吹き出し: ポインタの所（枠の左上からの px）に、見出しと、色の印・名前・値の行
interface Tip extends TipContent {
  x: number
  y: number
}

export function ChartView({
  table,
  props: placed,
  size,
  id,
  motion,
}: {
  table: Table
  props: ChartProps
  size: Size
  id: string
  motion: { trigger: MotionTrigger | null; round: number } // 動かすきっかけと、その回の番号（変われば描き直して動かし直す）
}) {
  const t = useMessages(kit)
  const ref = useRef<HTMLDivElement>(null)
  const look = useChartLook(ref)
  const [tip, setTip] = useState<Tip | null>(null)
  // 凡例でポインタを乗せている系列（円は切れの色の番号）。ほかの系列を薄くする
  const [focus, setFocus] = useState<number | null>(null)
  const dim: Dim = key => (focus !== null && focus !== key) || undefined
  const legend = { dim, focus: setFocus }
  // 項目の文字の領域のつまみをドラッグしている間の大きさ
  const [dragged, setDragged] = useState<number | undefined>(undefined)
  const props = dragged === undefined ? placed : { ...placed, labelSize: dragged }
  let grip: ReactNode = null
  const hover = (e: PointerEvent, next: TipContent) => {
    const box = e.currentTarget.closest("svg")?.getBoundingClientRect()
    if (!box) return
    // 画面の倍率で縮んでいても、枠の上の px にする
    const scale = box.width / size.w
    setTip({ ...next, x: (e.clientX - box.left) / scale, y: (e.clientY - box.top) / scale })
  }
  const leave = () => setTip(null)
  let body: ReactNode
  if (props.view === "pie") {
    const pie = pieLayout(table, props, size, t("Other"))
    if (pie && !pie.ok)
      return <Notice>{t(pie.problem === "negative" ? "Pie cannot show negative values" : "All values are 0")}</Notice>
    body = pie ? (
      <PieChart pie={pie} sweep={look.motions.pie === "sweep"} hover={hover} leave={leave} legend={legend} />
    ) : null
  } else if (props.view === "radar") {
    const rd = radarLayout(table, props, size)
    if (rd && !rd.ok) return <Notice>{t("A radar chart needs a table of 3 to 6 rows")}</Notice>
    body = rd ? (
      <RadarChart rd={rd} names={seriesNames(table, props)} hover={hover} leave={leave} legend={legend} />
    ) : null
  } else if (props.view === "scatter") {
    const sc = scatterLayout(table, props, size)
    body = sc ? <ScatterChart sc={sc} hover={hover} leave={leave} /> : null
  } else {
    const c = cartesianLayout(table, props, size)
    body = c ? (
      <CartesianChart
        c={c}
        names={seriesNames(table, props)}
        radius={look.radius}
        hover={hover}
        leave={leave}
        legend={legend}
      />
    ) : null
    if (c) grip = <LabelGrip c={c} size={size} id={id} onDrag={setDragged} />
  }
  if (!body) return <Notice>{t("Choose the axes")}</Notice>
  return (
    <div className={styles.chart} ref={ref}>
      <svg
        key={motion.round}
        className={styles.svg}
        data-motion={motion.trigger ?? undefined}
        data-bar-motion={look.motions.bar}
        data-line-motion={look.motions.line}
        data-dot-motion={look.motions.dot}
        data-pie-motion={look.motions.pie}
        data-radar-motion={look.motions.radar}
        width={size.w}
        height={size.h}
        viewBox={`0 0 ${size.w} ${size.h}`}
        role="img"
        aria-label={t(CHART_VIEW_TITLES[props.view])}
      >
        {body}
      </svg>
      {grip}
      {tip && (
        <div className={styles.tip} style={{ left: tip.x + 10, top: tip.y + 10 }} role="tooltip">
          <div className={styles.tipTitle}>
            <EmojiText text={tip.title} />
          </div>
          {tip.lines.map((l, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 同じ名前の系列が 2 つあっても重ならない鍵にする（並びは吹き出しごとに決まる）
            <div key={`${i}:${l.name}`} className={styles.tipLine}>
              {l.color !== undefined && <span className={styles.tipKey} style={{ background: color(l.color) }} />}
              <span>
                <EmojiText text={l.name} />
              </span>
              <span className={styles.tipValue}>{l.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className={styles.notice} data-notice>
      {children}
    </div>
  )
}

type Hover = (e: PointerEvent, tip: TipContent) => void
// 凡例で目立たせている系列のほかか（系列の番号、円は切れの色の番号 key）。ほかなら data-dim に置く true
type Dim = (key: number) => true | undefined
// 凡例で系列を目立たせる口: 薄くするかと、目立たせる系列を変える（null で戻す）
interface LegendFocus {
  dim: Dim
  focus: (key: number | null) => void
}

function Legend({
  items,
  legend,
}: {
  items: readonly { series?: number; color?: number; name?: string; text?: string; x: number; y: number }[]
  legend: LegendFocus
}) {
  return (
    <g data-legend>
      {items.map(item => (
        <g
          key={`${item.x},${item.y}`}
          data-dim={legend.dim(item.series ?? item.color ?? 0)}
          onPointerEnter={() => legend.focus(item.series ?? item.color ?? 0)}
          onPointerLeave={() => legend.focus(null)}
        >
          <rect
            x={item.x}
            y={item.y + (L.legend - L.swatch) / 2}
            width={L.swatch}
            height={L.swatch}
            rx={2}
            fill={color(item.series ?? item.color ?? 0)}
          />
          <EmojiSvgText
            className={styles.text}
            text={item.name ?? item.text ?? ""}
            font={L.font}
            x={item.x + L.swatch + 4}
            y={item.y + L.legend / 2 + 4}
          />
        </g>
      ))}
    </g>
  )
}

function CartesianChart({
  c,
  names,
  radius,
  hover,
  leave,
  legend,
}: {
  c: CartesianLayout
  names: readonly string[]
  radius: number
  hover: Hover
  leave: () => void
  legend: LegendFocus
}) {
  const { plot, horizontal } = c
  const tipOf = (row: string) => cartesianTip(c, row, names)
  return (
    <>
      <g data-grid>
        {c.ticks.map(tk =>
          horizontal ? (
            <line key={tk.text} className={styles.grid} x1={tk.pos} x2={tk.pos} y1={plot.y} y2={plot.y + plot.h} />
          ) : (
            <line key={tk.text} className={styles.grid} x1={plot.x} x2={plot.x + plot.w} y1={tk.pos} y2={tk.pos} />
          ),
        )}
      </g>
      <g data-ticks>
        {c.ticks.map(tk =>
          horizontal ? (
            <text
              key={tk.text}
              className={styles.text}
              x={tk.pos}
              y={plot.y + plot.h + L.tickGap + 11}
              textAnchor="middle"
            >
              {tk.text}
            </text>
          ) : (
            <text key={tk.text} className={styles.text} x={plot.x - L.tickGap} y={tk.pos + 4} textAnchor="end">
              {tk.text}
            </text>
          ),
        )}
      </g>
      <g data-categories>
        {c.categories
          .filter(k => k.shown)
          .map(k =>
            horizontal ? (
              <EmojiSvgText
                key={k.row}
                className={styles.text}
                text={k.text}
                font={L.font}
                x={plot.x - L.tickGap}
                y={k.center + 4}
                textAnchor="end"
              />
            ) : c.rotate ? (
              // 45 度に傾け、文字の終わりを項目の真ん中の下に置く
              <EmojiSvgText
                key={k.row}
                className={styles.text}
                text={k.text}
                font={L.font}
                x={k.center + 4}
                y={c.labelArea.y + 8}
                textAnchor="end"
                transform={`rotate(-45 ${k.center + 4} ${c.labelArea.y + 8})`}
              />
            ) : (
              <EmojiSvgText
                key={k.row}
                className={styles.text}
                text={k.text}
                font={L.font}
                x={k.center}
                y={c.labelArea.y + 11}
                textAnchor="middle"
              />
            ),
          )}
      </g>
      {/* 棒は値 0 の線から伸びる（動きの基準の所） */}
      <g
        data-bars
        data-horizontal={horizontal || undefined}
        style={{ "--zero": horizontal ? `${c.zero}px 0px` : `0px ${c.zero}px` } as CSSProperties}
      >
        {c.bars.map(b => (
          <path
            key={`${b.row}-${b.series}`}
            d={barPath(b, horizontal, c.zero, radius)}
            fill={color(b.series)}
            data-bar
            data-dim={legend.dim(b.series)}
            onPointerMove={e => hover(e, tipOf(b.row))}
            onPointerLeave={leave}
          />
        ))}
      </g>
      {horizontal ? (
        <line className={styles.base} x1={c.zero} x2={c.zero} y1={plot.y} y2={plot.y + plot.h} />
      ) : (
        <line className={styles.base} x1={plot.x} x2={plot.x + plot.w} y1={c.zero} y2={c.zero} />
      )}
      <g data-lines>
        {c.lines.map(l => (
          <g key={l.series} data-dim={legend.dim(l.series)}>
            <polyline
              className={styles.line}
              points={l.points.map(p => `${p.x},${p.y}`).join(" ")}
              pathLength={1}
              stroke={color(l.series)}
              data-line
            />
            {l.points.map(p => (
              <circle
                key={p.row}
                className={styles.dot}
                cx={p.x}
                cy={p.y}
                fill={color(l.series)}
                onPointerMove={e => hover(e, tipOf(p.row))}
                onPointerLeave={leave}
              />
            ))}
          </g>
        ))}
      </g>
      <Legend items={c.legend} legend={legend} />
    </>
  )
}

function PieChart({
  pie,
  sweep,
  hover,
  leave,
  legend,
}: {
  pie: Extract<PieLayout, { ok: true }>
  sweep: boolean // 12 時から右回りに広げて見せるか（扇の全体を、太い円の線の覆いで隠しておき、線を伸ばす）
  hover: Hover
  leave: () => void
  legend: LegendFocus
}) {
  const mask = useId()
  const { center, r } = pie
  return (
    <>
      {sweep && (
        <mask id={mask}>
          <circle
            data-sweep
            cx={center.x}
            cy={center.y}
            r={r / 2 + 1}
            fill="none"
            stroke="white"
            strokeWidth={r + 2}
            pathLength={1}
            transform={`rotate(-90 ${center.x} ${center.y})`}
          />
        </mask>
      )}
      <g data-slices mask={sweep ? `url(#${mask})` : undefined}>
        {pie.slices.map(s => (
          <path
            key={s.rows.join(",")}
            className={styles.slice}
            d={s.path}
            fill={color(s.color)}
            data-slice
            data-dim={legend.dim(s.color)}
            onPointerMove={e => hover(e, pieTip(s))}
            onPointerLeave={leave}
          />
        ))}
      </g>
      <Legend items={pie.legend} legend={legend} />
    </>
  )
}

function RadarChart({
  rd,
  names,
  hover,
  leave,
  legend,
}: {
  rd: Extract<RadarLayout, { ok: true }>
  names: readonly string[]
  hover: Hover
  leave: () => void
  legend: LegendFocus
}) {
  const { center } = rd
  return (
    <>
      <g data-grid>
        {rd.rings.map(ring => (
          <polygon key={ring} className={styles.ring} points={ring} />
        ))}
        {rd.spokes.map(s => (
          <line key={s.row} className={styles.grid} x1={center.x} y1={center.y} x2={s.end.x} y2={s.end.y} />
        ))}
      </g>
      <g data-ticks>
        {rd.ticks.map(tk => (
          <text key={tk.text} className={styles.text} x={tk.x + L.tickGap} y={tk.y + 4}>
            {tk.text}
          </text>
        ))}
      </g>
      <g data-categories>
        {rd.spokes.map(s => (
          <EmojiSvgText
            key={s.row}
            className={styles.text}
            text={s.text}
            font={L.font}
            x={s.at.x}
            y={s.at.y}
            textAnchor={s.anchor}
          />
        ))}
      </g>
      {/* 多角形は真ん中から広がる（動きの基準の所） */}
      <g data-radar style={{ "--center": `${center.x}px ${center.y}px` } as CSSProperties}>
        {/* 薄くするのは動く多角形（data-area）の外の g（動きの opacity とぶつけない） */}
        {rd.areas.map(a => (
          <g key={a.series} data-dim={legend.dim(a.series)}>
            <g data-area>
              <polygon className={styles.area} points={a.shape} stroke={color(a.series)} fill={color(a.series)} />
              {a.points.map(p => (
                <circle
                  key={p.row}
                  className={styles.vertex}
                  data-vertex
                  cx={p.x}
                  cy={p.y}
                  fill={color(a.series)}
                  onPointerMove={e => hover(e, radarTip(rd, p.row, names))}
                  onPointerLeave={leave}
                />
              ))}
            </g>
          </g>
        ))}
      </g>
      <Legend items={rd.legend} legend={legend} />
    </>
  )
}

function ScatterChart({ sc, hover, leave }: { sc: ScatterLayout; hover: Hover; leave: () => void }) {
  const { plot } = sc
  return (
    <>
      <g data-grid>
        {sc.yTicks.map(tk => (
          <line key={tk.text} className={styles.grid} x1={plot.x} x2={plot.x + plot.w} y1={tk.pos} y2={tk.pos} />
        ))}
        {sc.xTicks.map(tk => (
          <line key={tk.text} className={styles.grid} x1={tk.pos} x2={tk.pos} y1={plot.y} y2={plot.y + plot.h} />
        ))}
      </g>
      <g data-ticks>
        {sc.yTicks.map(tk => (
          <text key={tk.text} className={styles.text} x={plot.x - L.tickGap} y={tk.pos + 4} textAnchor="end">
            {tk.text}
          </text>
        ))}
        {sc.xTicks.map(tk => (
          <text
            key={tk.text}
            className={styles.text}
            x={tk.pos}
            y={plot.y + plot.h + L.tickGap + 11}
            textAnchor="middle"
          >
            {tk.text}
          </text>
        ))}
      </g>
      <g data-dots>
        {sc.dots.map(d => (
          <circle
            key={d.row}
            className={styles.dot}
            cx={d.x}
            cy={d.y}
            fill={color(0)}
            data-dot
            onPointerMove={e => hover(e, scatterTip(sc, d))}
            onPointerLeave={leave}
          />
        ))}
      </g>
    </>
  )
}
