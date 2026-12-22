// シーケンス図の絵: 並べたとおりに、縦の線・囲み・処理バー・矢印と、名前の箱・字・補足を描く。入力は受けない（ステージのビューと印刷が共に使う）。
// writing は、入力Formで書いている物の id（字を描かない）
import { type CSSProperties, Fragment } from "react"
import type { Size } from "../../../../plugin-api"
import { useMessages, useUiCatalog } from "../../../../plugin-api/ui"
import type { RichLine } from "../../../base"
import { RichText } from "../../../base/ui"
import { BAR_SHIFT, BAR_W } from "../activation"
import { kit } from "../kit"
import { ICON_W, type LaidArrow, type LaidHead, MARGIN, SELF_H, SELF_W, type SequenceLayout } from "../layout"
import { headPaint } from "../paint"
import { TAG_W } from "./hits"
import styles from "./SequenceView.module.css"

const TIP_L = 9 // 矢じりの長さ
const TIP_H = 4 // 矢じりの、線からの高さ

function Lines({ lines }: { lines: readonly RichLine[] }) {
  return lines.map((line, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: 行は折り返した順の並びで、並べ替えない
    <Fragment key={i}>
      {i > 0 && "\n"}
      <RichText line={line} />
    </Fragment>
  ))
}

function ArrowLine({ arrow: a }: { arrow: LaidArrow }) {
  const y = a.self ? a.y + SELF_H : a.y // 矢じりの高さ
  const back = a.self || a.x2 < a.x1 ? 1 : -1 // 矢じりの根元の向き
  const base = a.x2 + TIP_L * back
  const d = a.self ? `M${a.x1} ${a.y}H${Math.max(a.x1, a.x2) + SELF_W}V${y}H${base}` : `M${a.x1} ${a.y}H${base}`
  return (
    <g data-kind={a.kind}>
      <path className={styles.arrow} d={d} />
      <path className={styles.tip} d={`M${a.x2} ${y}L${base} ${y - TIP_H}V${y + TIP_H}Z`} />
    </g>
  )
}

function Head({ head: h, y, hidden }: { head: LaidHead; y: number; hidden: boolean }) {
  const icons = useUiCatalog().enumValueIcons
  const icon = h.icon === undefined ? undefined : icons.get(h.icon)
  const picture = typeof icon === "object" && icon !== null && "closed" in icon && "open" in icon ? icon.closed : icon
  return (
    <div className={styles.head} style={{ left: h.x, top: y, width: h.w, height: h.h, ...headPaint(h.color) }}>
      {picture && (
        <span className={styles.icon} style={{ width: ICON_W, height: ICON_W }}>
          {picture}
        </span>
      )}
      <span>{!hidden && <Lines lines={h.lines} />}</span>
    </div>
  )
}

export function SequenceLayoutView({ laid, paper, writing }: { laid: SequenceLayout; paper: Size; writing?: string }) {
  const t = useMessages(kit)
  const cx = new Map(laid.heads.map(h => [h.id, h.cx]))
  const top = laid.heads[0] ? laid.heads[0].y + laid.heads[0].h : 0
  const at = (r: { x: number; y: number; w: number; h: number }): CSSProperties => ({
    left: r.x,
    top: r.y,
    width: r.w,
    height: r.h,
  })
  return (
    <>
      <svg className={styles.lines} width={paper.w} height={paper.h} aria-hidden="true">
        {laid.heads.map(h => (
          <path key={h.id} className={styles.lifeline} d={`M${h.cx} ${top}V${laid.bottom}`} />
        ))}
        {laid.blocks.map(b => (
          <g key={b.id}>
            <rect className={styles.block} x={b.x} y={b.y} width={b.w} height={b.h} rx="6" />
            {b.sections.slice(1).map(s => (
              <path key={s.id} className={styles.divider} d={`M${b.x} ${s.y}H${b.x + b.w}`} />
            ))}
          </g>
        ))}
        {laid.bars.map(b => (
          <rect
            key={b.step}
            className={styles.bar}
            x={(cx.get(b.lifeline) ?? 0) - BAR_W / 2 + b.level * BAR_SHIFT}
            y={b.top}
            width={BAR_W}
            height={b.bottom - b.top}
            rx="1.5"
          />
        ))}
        {laid.arrows.map(a => (
          <ArrowLine key={a.id} arrow={a} />
        ))}
      </svg>
      {laid.blocks.map(b => (
        <Fragment key={b.id}>
          <div className={styles.tag} style={{ left: b.x, top: b.y, width: TAG_W - 8 }}>
            {t(b.kind)}
          </div>
          {b.sections.map((s, i) => {
            const skip = i === 0 ? TAG_W : 8
            return (
              <div
                key={s.id}
                className={styles.caption}
                style={{ left: s.x + skip, top: s.y + 2, maxWidth: s.w - skip - 8 }}
              >
                {writing !== s.id && <Lines lines={s.lines} />}
              </div>
            )
          })}
        </Fragment>
      ))}
      {laid.arrows.map(
        a =>
          a.text.w > 0 &&
          writing !== a.id && (
            <div key={a.id} className={styles.text} data-self={a.self} style={at(a.text)}>
              <Lines lines={a.lines} />
            </div>
          ),
      )}
      {laid.remarks.map(r => (
        <div key={r.id} className={styles.remark} style={at(r)}>
          {writing !== r.id && <Lines lines={r.lines} />}
        </div>
      ))}
      {laid.repeats.map(y =>
        laid.heads.map(h => (
          <div key={`${y}-${h.id}`} className={styles.above} style={at({ x: h.x, y: y - MARGIN, w: h.w, h: MARGIN })} />
        )),
      )}
      {[laid.heads[0]?.y ?? 0, ...laid.repeats].map(y =>
        laid.heads.map(h => <Head key={`${y}-${h.id}`} head={h} y={y} hidden={writing === h.id} />),
      )}
    </>
  )
}
