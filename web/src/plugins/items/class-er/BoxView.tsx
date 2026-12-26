// クラスの箱とテーブルの箱のビュー: 上に見出し（ステレオタイプと名前）、区切り線の下に行の区画。高さと行の位置は size.ts のとおりに描く。
// 簡略表示かフル表示かは、箱の項目 display、無ければページの設定（CLASS_ER_DISPLAY）。簡略ではステレオタイプを隠し、名前を見出しの真ん中に置く。
// 行をダブルクリックすると行の編集のダイアログ、右クリックすると行のメニュー（row-context）、つかんで同じ区画の中で並べ替える。区画に乗せると右下に出る「＋」で行を足す
import { useRef, useState } from "react"
import { type ItemProps, NO_PAGE, NO_STAGE } from "../../../plugin-api"
import {
  type ItemViewProps,
  useActions,
  useCommand,
  useContextMenu,
  useCoreCatalog,
  useMessages,
  usePage,
  useStagePick,
} from "../../../plugin-api/ui"
import { DRAG_START, settingValue } from "../../base"
import { additivePressed, NO_THEME, OneLineText, useAnchorRef, useThemeVars } from "../../base/ui"
import type { Section } from "./actions"
import styles from "./BoxView.module.css"
import { CLASS, CLASS_ER_DISPLAY, ROW_CONTEXT, TABLE } from "./boxes"
import { BOX_ADD_ROW, BOX_EDIT_ROW, BOX_MOVE_ROW } from "./commands"
import { kit } from "./kit"
import {
  type AttrRow,
  attrText,
  type ColumnRow,
  columnTexts,
  type Display,
  type OpRow,
  opText,
  stereotypeText,
} from "./model"
import { BOX_LOOK, headHeight, tableColumns } from "./size"

const inside = { onPointerDown: (e: { stopPropagation(): void }) => e.stopPropagation() }

// 箱の簡略表示かフル表示か（箱の項目、無ければページの設定）
function useDisplay(own: Display | undefined): Display {
  const catalog = useCoreCatalog()
  const page = usePage()
  if (own) return own
  return page === NO_PAGE ? "full" : settingValue(catalog, page, CLASS_ER_DISPLAY)
}

// 行を運んでいる間の見た目: 運んでいる行と、ポインタに付いて動いた量（紙の上の px）、落とす所の光る線の高さ（区画の上の縁から）
interface Carried {
  row: string
  dy: number
  bar: number
}
// 運んでいる行の要素に付ける物（運んでいない行には何も付けない）
type CarryOf = (row: string) => { "data-carried"?: true; style?: React.CSSProperties }

// 行の区画（行と、行を足す「＋」）。行はリストの行と同じに、つかんで同じ区画の中の別の所へ落として並べ替える
function Rows({
  box,
  section,
  count,
  children,
}: {
  box: string
  section: Section
  count: number
  children: (carryOf: CarryOf) => React.ReactNode
}) {
  const t = useMessages(kit)
  const add = useCommand(BOX_ADD_ROW.id)
  const move = useCommand(BOX_MOVE_ROW.id)
  const { select } = useActions()
  const pans = useStagePick(at => at !== NO_STAGE && at.pans)
  const carry = useRef<{
    pointer: number
    row: string
    start: number
    moving: boolean
    stay?: boolean
    before?: string
  } | null>(null)
  const [carried, setCarried] = useState<Carried | null>(null)
  const label = section === "attrs" ? t("Attributes") : section === "ops" ? t("Operations") : t("Columns")
  const end = (drop: boolean) => {
    const c = carry.current
    carry.current = null
    setCarried(null)
    if (drop && c?.moving && !c.stay)
      move.run({ box, row: c.row, ...(c.before === undefined ? {} : { before: c.before }) })
  }
  const carryOf: CarryOf = row =>
    carried?.row === row ? { "data-carried": true, style: { transform: `translateY(${carried.dy}px)` } } : {}
  return (
    <ul
      className={styles.section}
      style={{ height: 1 + 2 * BOX_LOOK.section + count * BOX_LOOK.row }}
      aria-label={label}
      data-section={section}
      onPointerDown={e => {
        const li = (e.target as HTMLElement).closest<HTMLElement>("[data-row]")
        // 紙をずらす道具の間と、選択に足す・外す押しは、押したことを紙へ渡す
        if (e.button !== 0 || pans || additivePressed(e) || !li?.dataset.row || !move.enabled) return
        e.stopPropagation()
        select([box])
        carry.current = { pointer: e.pointerId, row: li.dataset.row, start: e.clientY, moving: false }
      }}
      onPointerMove={e => {
        const c = carry.current
        if (c?.pointer !== e.pointerId) return
        if (!c.moving) {
          if (Math.abs(e.clientY - c.start) < DRAG_START) return
          c.moving = true
          e.currentTarget.setPointerCapture(e.pointerId)
        }
        const ul = e.currentTarget
        const scale = ul.getBoundingClientRect().height / ul.offsetHeight || 1
        const rows = [...ul.querySelectorAll<HTMLElement>(":scope > [data-row]")]
        const at = rows.findIndex(li => li.dataset.row === c.row)
        const others = rows.filter(li => li.dataset.row !== c.row)
        // ポインタが真ん中より上にある、一番上の行の前に落とす（無ければ区画の最後）
        const next = others.find(li => {
          const r = li.getBoundingClientRect()
          return e.clientY < r.top + r.height / 2
        })
        const before = next?.dataset.row
        const last = others.at(-1)
        const bar = next ? next.offsetTop : last ? last.offsetTop + last.offsetHeight : BOX_LOOK.section
        c.before = before
        c.stay = before === rows[at + 1]?.dataset.row // 元の所（すぐ下の行の前）に落とすときは動かさない
        setCarried({ row: c.row, dy: (e.clientY - c.start) / scale, bar })
      }}
      onPointerUp={e => {
        if (carry.current?.pointer === e.pointerId) end(true)
      }}
      onPointerCancel={() => end(false)}
    >
      {children(carryOf)}
      {carried && <li className={styles.dropBar} style={{ top: carried.bar - 1 }} aria-hidden="true" />}
      {add.enabled && (
        <button
          type="button"
          className={styles.add}
          aria-label={`${t("Add row")}: ${label}`}
          {...inside}
          onDoubleClick={e => e.stopPropagation()}
          onClick={() => add.run({ box, section })}
        >
          +
        </button>
      )}
    </ul>
  )
}

// 行（ダブルクリックで編集、右クリックでメニュー）
function useRowHandlers(box: string) {
  const edit = useCommand(BOX_EDIT_ROW.id)
  const openMenu = useContextMenu(ROW_CONTEXT)
  const anchor = useAnchorRef()
  return (row: string) => ({
    ref: anchor(row),
    "data-row": row,
    onDoubleClick: (e: React.MouseEvent) => {
      e.stopPropagation()
      edit.run({ box, row })
    },
    onContextMenu: (e: React.MouseEvent) => openMenu(e, { box, row }),
  })
}

function Head({
  name,
  stereotype,
  abstract,
  display,
}: {
  name: string
  stereotype: string
  abstract: boolean
  display: Display
}) {
  const shown = display === "full" ? stereotypeText(stereotype) : ""
  return (
    <div className={styles.head} style={{ height: headHeight(stereotype) }}>
      {shown !== "" && <OneLineText as="div" text={shown} className={styles.stereotype} />}
      <OneLineText as="div" text={name} className={`${styles.name} ${abstract ? styles.abstract : ""}`} />
    </div>
  )
}

export function ClassView({
  props,
  id,
  content,
}: ItemViewProps<
  ItemProps<typeof CLASS.id>,
  { readonly attrs?: readonly AttrRow[]; readonly ops?: readonly OpRow[] }
>) {
  const display = useDisplay(props.display)
  const vars = useThemeVars(props.theme ?? NO_THEME, CLASS.tokens)
  const row = useRowHandlers(id)
  const attrs = content.attrs ?? []
  const ops = content.ops ?? []
  return (
    <div className={styles.box} style={vars} data-kind="class" data-theme={props.theme} data-display={display}>
      <Head name={props.name} stereotype={props.stereotype} abstract={props.abstract} display={display} />
      <Rows box={id} section="attrs" count={attrs.length}>
        {carryOf =>
          attrs.map(r => (
            <li
              key={r.id}
              className={`${styles.row} ${r.props.static ? styles.static : ""}`}
              {...row(r.id)}
              {...carryOf(r.id)}
            >
              {attrText(r.props, display)}
            </li>
          ))
        }
      </Rows>
      <Rows box={id} section="ops" count={ops.length}>
        {carryOf =>
          ops.map(r => (
            <li
              key={r.id}
              className={`${styles.row} ${r.props.static ? styles.static : ""} ${r.props.abstract ? styles.abstract : ""}`}
              {...row(r.id)}
              {...carryOf(r.id)}
            >
              {opText(r.props, display)}
            </li>
          ))
        }
      </Rows>
    </div>
  )
}

export function TableView({
  props,
  id,
  content,
}: ItemViewProps<ItemProps<typeof TABLE.id>, { readonly columns?: readonly ColumnRow[] }>) {
  const display = useDisplay(props.display)
  const vars = useThemeVars(props.theme ?? NO_THEME, TABLE.tokens)
  const row = useRowHandlers(id)
  const columns = content.columns ?? []
  const widths = tableColumns(content)
  return (
    <div className={styles.box} style={vars} data-kind="table" data-theme={props.theme} data-display={display}>
      <Head name={props.name} stereotype="" abstract={false} display={display} />
      <Rows box={id} section="columns" count={columns.length}>
        {carryOf =>
          columns.map(r => {
            const texts = columnTexts(r.props, display)
            return (
              <li key={r.id} className={`${styles.row} ${styles.column}`} {...row(r.id)} {...carryOf(r.id)}>
                <span className={styles.key} style={{ width: widths.key }}>
                  {texts.key}
                </span>
                <span className={styles.columnName} style={{ width: widths.name }}>
                  {texts.name}
                </span>
                {texts.type !== "" && <span className={styles.type}>{texts.type}</span>}
              </li>
            )
          })
        }
      </Rows>
    </div>
  )
}
