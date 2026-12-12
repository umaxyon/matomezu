// チャートのビュー: 枠の中に、文字の領域（キャプションと本文。base の CaptionBodyView）と、表やグラフを描く所を上下に並べる（areas.ts）。
// 指すデータセットの表（useUsedPage で読む）が無い間は、点線の枠で、描く所の真ん中に「No Data」と出す。表があれば、軸を描く軸（axes.ts の drawnAxes）にして、見た目が表なら見出しの行（列の名前）の下に行を並べた表
// （数の列は右寄せ、文字の列は左寄せ。列の幅と行の高さは size.ts の値で、セルの中では折り返さない。入りきらない行と列は描く所の中でスクロールする）、
// グラフの見た目なら、グラフ（ChartView）を描く。数字のカードなら、値の列ごとのカード（card.ts。外の枠は描かない）を横に並べ、入りきらなければ折り返す。
// チャートを選んでいる間（紙をずらす道具の間は除く）は、本文の列の端につまみを出し、離したら本文の幅（bodyWidth）をアクション item-update で書く。
// 表やグラフの動き（motion.ts）のきっかけは、ここで前の様子と比べて決める（表からグラフに変えたのも、見た目を変えたきっかけにする）。
// チャートにテーマ（theme）を当てていれば、そのテーマのチャートのテーマキーで描く。ページのタイプが使えないテーマならページのテーマのまま
import { type ReactNode, useState } from "react"
import { type ItemProps, NO_PAGE } from "../../../../plugin-api"
import { type ItemViewProps, useMessages, usePerform, useStagePick, useUsedPage } from "../../../../plugin-api/ui"
import { FULL_WIDTH, stagePageId, textColorId, textColorVarName } from "../../../base"
import {
  CaptionBodyView,
  EmojiText,
  NO_THEME,
  OneLineText,
  StarRow,
  useBodyGrips,
  useThemeVars,
} from "../../../base/ui"
import type { Cell, Table } from "../dataset/table"
import { cellText } from "../dataset/table"
import { kit } from "../kit"
import { areasOf } from "./areas"
import { drawnAxes } from "./axes"
import styles from "./ChartItemView.module.css"
import { ChartView } from "./ChartView"
import { type Card, cardsOf } from "./card"
import { badgeOf, type CellVisuals, PLAIN_BADGE, starFill, starsOf, starValue } from "./cell-visuals"
import { CHART, CHART_TOKENS } from "./chart"
import { type MotionState, type MotionTrigger, motionOf, motionState } from "./motion"
import { columnWidths, ROW_HEIGHT, TABLE_LOOK } from "./size"
import { NO_TABLE, tableOfPage } from "./table-in"

type ChartProps = ItemProps<typeof CHART.id>

export function ChartItemView({ props: placed, size, id }: ItemViewProps<ChartProps>) {
  const t = useMessages(kit)
  const used = useUsedPage({ id, x: 0, y: 0, item: CHART.id, props: placed }, placed.dataset ?? "")
  const found = used === NO_PAGE ? NO_TABLE : tableOfPage(used)
  const table = found === NO_TABLE ? undefined : found
  const props = table ? drawnAxes(placed, table) : placed
  const vars = useThemeVars(props.theme ?? NO_THEME, CHART_TOKENS)
  const page = useStagePick(at => stagePageId(at))
  const perform = usePerform()
  const grips = useBodyGrips(id, "@matomezu/paper:item-update")
  const areas = areasOf(props, size)
  const motion = useMotion(motionState(table, props))
  const text = areas.text && (
    <div className={styles.text} style={{ height: areas.text.height }}>
      <CaptionBodyView
        props={props}
        inner={areas.text.inner}
        least={areas.text.least}
        maxH={areas.text.maxH}
        grips={grips}
        lineColor="var(--data-line)"
        onBodyWidth={bodyWidth => {
          if (page !== NO_PAGE)
            perform(
              "@matomezu/paper:item-update",
              { item: id, props: { bodyWidth: bodyWidth === FULL_WIDTH ? null : bodyWidth } },
              { page },
            )
        }}
      />
    </div>
  )
  let body: ReactNode
  if (!table) body = <div className={styles.noData}>{t("No Data")}</div>
  else if (props.view === "card") body = <CardsView cards={cardsOf(table, props)} />
  else if (props.view !== "table")
    body = <ChartView table={table} props={props} size={areas.content} id={id} motion={motion} />
  else body = <TableView table={table} visuals={props.cellVisuals} />
  return (
    <div
      className={styles.frame}
      style={vars}
      data-theme={props.theme}
      data-view={props.view}
      data-border={props.border}
      data-empty={table ? undefined : ""}
    >
      {!areas.contentTop && text}
      <div className={styles.content} style={{ height: areas.content.h }}>
        {body}
      </div>
      {areas.contentTop && text}
    </div>
  )
}

// 前に描いたときの様子と比べた、動かすきっかけ（変わったときだけ回の番号を増やす。初めて描いたときは draw）。
// 様子が変われば、描いている間に覚え直す（React の、前の値から決まる状態の形）
function useMotion(next: MotionState | null): { trigger: MotionTrigger | null; round: number } {
  const [last, setLast] = useState<{
    state: MotionState | null | undefined
    trigger: MotionTrigger | null
    round: number
  }>({ state: undefined, trigger: null, round: 0 })
  if (JSON.stringify(last.state) !== JSON.stringify(next) || last.state === undefined) {
    const trigger = motionOf(last.state, next)
    const now = trigger ? { state: next, trigger, round: last.round + 1 } : { ...last, state: next }
    setLast(now)
    return now
  }
  return last
}

// 差の文字の色: 良い向きは success、悪い向きは error（変わらなければ題の色）
const DELTA_COLORS = { good: textColorVarName(textColorId("success")), bad: textColorVarName(textColorId("error")) }

const TREND_MARKS = { up: "▲", down: "▼", flat: "±" } as const

function CardsView({ cards }: { cards: Card[] }) {
  return (
    <div className={styles.cards}>
      {cards.map(c => (
        <div key={c.column} className={styles.card} data-card={c.column}>
          <OneLineText as="div" className={styles.cardTitle} text={c.title} />
          <div className={styles.cardValue}>
            {c.value}
            {c.unit !== undefined && (
              <span className={styles.cardUnit}>
                <EmojiText text={c.unit} />
              </span>
            )}
          </div>
          {c.delta && (
            <OneLineText
              as="div"
              className={styles.cardDelta}
              data-trend={c.delta.trend}
              style={
                c.delta.good === null
                  ? undefined
                  : { color: `var(${c.delta.good ? DELTA_COLORS.good : DELTA_COLORS.bad})` }
              }
              text={`${TREND_MARKS[c.delta.trend]} ${c.delta.text}`}
            />
          )}
        </div>
      ))}
    </div>
  )
}

// 表のセル 1 つ: 列のセルのビジュアルで、文字・バッジ・星（と、出すなら値の数）に描く
function CellView({ visuals, column, value }: { visuals: CellVisuals | undefined; column: string; value: Cell }) {
  const stars = starsOf(visuals, column)
  if (stars)
    return (
      <span className={styles.stars} role="img" aria-label={cellText(value)}>
        <StarRow
          value={starValue(stars, value)}
          max={stars.max}
          starSize={TABLE_LOOK.star}
          fill={starFill(stars)}
          empty="var(--data-star-empty)"
        />
        {stars.valueShown === "shown" && <span>{cellText(value)}</span>}
      </span>
    )
  const badge = badgeOf(visuals, column, value)
  if (badge === undefined) return <EmojiText text={cellText(value)} />
  return (
    <span
      className={styles.badge}
      style={badge === PLAIN_BADGE ? undefined : { background: `var(${textColorVarName(badge)})` }}
    >
      <EmojiText text={cellText(value)} />
    </span>
  )
}

function TableView({ table, visuals }: { table: Table; visuals: CellVisuals | undefined }) {
  const widths = columnWidths(table, visuals)
  // セルの大きさ: 2 列目からは左に、2 行目からは上に罫線を引く
  const cell = (row: number, col: number) => ({
    width: widths[col],
    height: ROW_HEIGHT + (row > 0 ? TABLE_LOOK.rule : 0),
  })
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            {table.columns.map((c, i) => (
              <th key={c.id} data-type={c.type} style={cell(0, i)}>
                <EmojiText text={c.name} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, row) => (
            <tr key={r.id}>
              {r.cells.map((value, i) => {
                const column = table.columns[i]
                return (
                  <td key={column?.id} data-type={column?.type} style={cell(row + 1, i)}>
                    {column ? <CellView visuals={visuals} column={column.id} value={value} /> : null}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
