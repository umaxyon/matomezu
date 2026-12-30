// クラスの箱とテーブルの箱のビュー: 上に見出し（ステレオタイプと名前）、区切り線の下に行の区画。高さと行の位置は size.ts のとおりに描く。
// 簡略表示かフル表示かは、箱の項目 display、無ければページの設定（CLASS_ER_DISPLAY）。簡略ではステレオタイプを隠し、名前を見出しの真ん中に置く。
// 行をダブルクリックすると行の編集のダイアログ、右クリックすると行のメニュー（row-context）、つかんで同じ区画の中で並べ替える（base の usePointerDrag。Escape で取り消す）。区画に乗せると右下に出る「＋」で行を足す
import { type PointerEvent, useRef } from "react"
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
import { settingValue } from "../../base"
import {
  additivePressed,
  NO_DRAG_EDGE,
  NO_THEME,
  NOT_DRAGGING,
  OneLineText,
  type PointerDrag,
  useAnchorRef,
  usePointerDrag,
  useThemeVars,
} from "../../base/ui"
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
import { BOX_LOOK, headHeight, sectionHeight, tableColumns } from "./size"

const inside = { onPointerDown: (e: { stopPropagation(): void }) => e.stopPropagation() }

// 箱の簡略表示かフル表示か（箱の項目、無ければページの設定）
function useDisplay(own: Display | undefined): Display {
  const catalog = useCoreCatalog()
  const page = usePage()
  if (own) return own
  return page === NO_PAGE ? "full" : settingValue(catalog, page, CLASS_ER_DISPLAY)
}

// 行を運んでいる間の様子: 運んでいる行の、元の所から動いた量（紙の上の px）、落とす所の光る線の高さ（区画の上の縁から）、
// 落とす所（その行の前。STAY は元の所、LAST は区画の最後）
const STAY = "stay"
const LAST = "last"
interface Carried {
  dy: number
  bar: number
  to: { before: string } | typeof STAY | typeof LAST
}

// 区画 ul の行のドラッグ d の様子（その行がもう無ければ null）
function carriedIn(ul: HTMLUListElement, d: PointerDrag<string>): Carried | null {
  const rows = [...ul.querySelectorAll<HTMLElement>(":scope > [data-row]")]
  const at = rows.findIndex(li => li.dataset.row === d.key)
  const own = rows[at]
  if (!own) return null
  const box = ul.getBoundingClientRect()
  const scale = box.height / ul.offsetHeight || 1
  const others = rows.filter(li => li !== own)
  // ポインタが真ん中より上にある、一番上の行の前に落とす（無ければ区画の最後）
  const next = others.find(li => {
    const r = li.getBoundingClientRect()
    return d.y < r.top + r.height / 2
  })
  const last = others.at(-1)
  const before = next?.dataset.row
  return {
    dy: (d.y - d.grab.y - box.top) / scale - ul.clientTop - own.offsetTop,
    bar: next ? next.offsetTop : last ? last.offsetTop + last.offsetHeight : BOX_LOOK.section,
    // すぐ下の行の前は、元の所
    to: next === rows[at + 1] ? STAY : before === undefined ? LAST : { before },
  }
}

// 行の要素に付ける物（つかむ所と、運んでいる間の見た目）
type CarryOf = (row: string) => React.HTMLAttributes<HTMLLIElement> & { "data-carried"?: true }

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
  const ul = useRef<HTMLUListElement>(null)
  const { drag, handlers } = usePointerDrag<string>(d => {
    const to = ul.current && carriedIn(ul.current, d)?.to
    if (to && to !== STAY) move.run({ box, row: d.key, ...(to === LAST ? {} : to) })
  }, NO_DRAG_EDGE)
  const carried = drag !== NOT_DRAGGING && ul.current ? carriedIn(ul.current, drag) : null
  const label = section === "attrs" ? t("Attributes") : section === "ops" ? t("Operations") : t("Columns")
  const carryOf: CarryOf = row => {
    const grab = handlers(row)
    return {
      ...grab,
      onPointerDown: (e: PointerEvent<HTMLLIElement>) => {
        // 紙をずらす道具の間と、選択に足す・外す押しは、押したことを紙へ渡す
        if (e.button !== 0 || pans || additivePressed(e) || !move.enabled) return
        e.stopPropagation()
        select([box])
        grab.onPointerDown(e)
      },
      ...(carried && drag !== NOT_DRAGGING && drag.key === row
        ? { "data-carried": true, style: { transform: `translateY(${carried.dy}px)` } }
        : {}),
    }
  }
  return (
    <ul
      ref={ul}
      className={styles.section}
      style={{ height: 1 + sectionHeight(count) }}
      aria-label={label}
      data-section={section}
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
  const pans = useStagePick(at => at !== NO_STAGE && at.pans)
  const openMenu = useContextMenu(ROW_CONTEXT)
  const anchor = useAnchorRef()
  return (row: string) => ({
    ref: anchor(row),
    "data-row": row,
    onDoubleClick: (e: React.MouseEvent) => {
      if (pans) return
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
