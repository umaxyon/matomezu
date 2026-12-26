// リストのアイテムのビュー: 上にキャプションの見出し、その下に行を並べ、最後に行を足す「＋」の行（項目の addButton で隠せる。行が 0 のリストには出す）。行がリストの高さを超えたら、行の所だけをスクロールする
// （ホイールで行の並びがスクロールしている間は紙をずらさない。base のステージが決める）。外から行を見せるよう頼まれたら（Revealable）、その行を行の並びのスクロールの見える所へ動かす（reveal.ts）。
// 行の並びと高さは size.ts の listLayout のとおりに描く。
// 行をダブルクリックすると行の編集、右クリックすると行のメニュー（row-context）。チェックリストなら、行の左のチェックを押すだけで入れ切りする。
// 行を押すと行を選び（Mod か Shift を押していれば、このリストの行だけを選んでいれば足す・外す。ほかの物を選んでいれば、リストを押したことにして紙へ渡す）、行の並びに焦点を入れる（選んだ行への Delete を受ける）。
// 行の中の操作（チェック・「＋」・行のダブルクリックと右クリック）は、リストを動かす・リストの設定を開く操作に渡さない（リストを選んで動かすのは見出しと枠をつかんだとき。
// 行を押してドラッグを始めると、ダブルクリックがリストの方へ届いてしまうため）。
// 行を押して少し動かすと行のドラッグになり（押しただけ・ダブルクリック・チェックは行のドラッグにならない）、行のカードの写しがポインタに付いてきて、
// 落とす所の行と行の間に線が出る。チェック済みの行を寄せて見せているリストでは、チェック済みの行は動かせない。リストの行の並びの上か下の端へ寄せると、その向きへスクロールする（edge-scroll.tsx）。つかんだ行は元の所では隠し（場所は空けたまま）、同じリストのほかの行を薄くする（アイテムのドラッグと同じ見せ方）。
// 写し（ゴースト）はゴーストエリアに描くので、行の所のテーマと色の変数を写し取って当てる。
// 離すと、同じページのリスト（自分のリストも）のその位置へ動かす（list-move-row）。落とす所はポインタの下のリストの行の並びで決め、見せる順のとおりの位置にする。
// ドラッグの途中の行と、光る所はビューに持つ（画面の上に重ねて描く。紙は拡大縮小されているので、紙の外のゴーストエリアに描く）。
// 行の下の端をつかんでドラッグすると、その行の高さを 1 行刻みで変える（離したときに list-stretch-row。ドラッグの途中の動いた量だけはビューに持つ）。
// リストのテーマと色はリストのテーマキー（list-*）で描き、行はリストに従う。
// チェックリストでは、チェック済みの行を薄く描き（checkedGray）、先頭か最後に寄せて見せる（checkedOrder。見せる順と動かせる行は rows.ts）。
// 行は台紙の上の 1 枚ずつのカードで、カードの地・角・影・折り返しはテーマが決める（付箋紙のテーマでは付箋）。色はリストの台紙と見出しに塗る（paint.ts）

import { type CSSProperties, type PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { type ItemProps, NO_STAGE } from "../../../plugin-api"
import {
  type ItemViewProps,
  themeVars,
  useActions,
  useCommand,
  useContextMenu,
  useCoreCatalog,
  useMessages,
  useReadStageView,
  useStagePick,
} from "../../../plugin-api/ui"
import { DRAG_START, resolveTokens, toPaperDelta } from "../../base"
import {
  additivePressed,
  GhostArea,
  NO_THEME,
  OneLineText,
  useAnchorRef,
  useRevealable,
  useThemeVars,
} from "../../base/ui"
import { LIST_ADD_ROW, LIST_CHECK, LIST_EDIT_ROW, LIST_MOVE_ROW, LIST_STRETCH_ROW } from "./commands"
import { listEdgeScroller } from "./edge-scroll"
import { kit } from "./kit"
import styles from "./ListView.module.css"
import { LIST, LIST_ROWS_SCOPE, type ListRow, ROW_CONTEXT } from "./list"
import { listPaintVars } from "./paint"
import { Ghost, RowFace } from "./RowFace"
import { rowScroll } from "./reveal"
import { BAR_HALF, type Drop, dropAt, type GhostLook, ghostLook } from "./row-drag"
import { canCarry, rowPress, shownOrder } from "./rows"
import { linesFor, listLayout, rowHeight } from "./size"

// リストを描くテーマキー
const LOOK_TOKENS = LIST.tokens

const inside = { onPointerDown: (e: { stopPropagation(): void }) => e.stopPropagation() }

// 行のドラッグ: 押した行と位置、動かし始めたか、写しの見た目
interface Carry {
  pointer: number
  row: ListRow
  start: { x: number; y: number }
  moving: boolean
  look?: GhostLook
}

// 行の高さを変えているドラッグ: つかんだ行と、その高さ（紙の上）、押したときのポインタの位置
interface Stretch {
  pointer: number
  row: string
  height: number
  start: number
}

export function ListView({
  props,
  size,
  id,
  content,
  zoom,
}: ItemViewProps<ItemProps<typeof LIST.id>, { readonly children?: readonly ListRow[] }>) {
  const t = useMessages(kit)
  const anchor = useAnchorRef() // 行にアンカーを付ける（そばにスタンドを立てられる）
  // 外から行を見せるよう頼まれたら（Revealable）、行の並びのスクロールでその行を見える所へ動かす
  const rowsBox = useRef<HTMLDivElement | null>(null)
  const revealable = useRevealable({
    reveal: row => {
      const box = rowsBox.current
      const li = box?.querySelector(`[data-row="${CSS.escape(row)}"]`)
      if (!box || !li) return
      const b = box.getBoundingClientRect()
      const r = li.getBoundingClientRect()
      box.scrollTop += rowScroll((r.top - b.top) / zoom, r.height / zoom, box.clientHeight)
    },
  })
  const rowsRef = useCallback(
    (el: HTMLDivElement | null) => {
      rowsBox.current = el
      revealable(el)
    },
    [revealable],
  )
  const catalog = useCoreCatalog()
  const rows: readonly ListRow[] = content.children ?? []
  const theme = props.theme
  const vars = useThemeVars(theme ?? NO_THEME, LOOK_TOKENS)
  const add = useCommand(LIST_ADD_ROW.id)
  const edit = useCommand(LIST_EDIT_ROW.id)
  const check = useCommand(LIST_CHECK.id)
  const openMenu = useContextMenu(ROW_CONTEXT)
  const stretchRow = useCommand(LIST_STRETCH_ROW.id)
  const moveRow = useCommand(LIST_MOVE_ROW.id)
  // 写しに写し取るテーマの変数の名前（テーマが違ってもテーマキーは同じ）
  const ghostNames = useMemo(() => {
    const any = [...catalog.themes.keys()][0]
    if (any === undefined) return []
    return Object.keys(themeVars(resolveTokens(catalog, any, LOOK_TOKENS))).filter(k => k.startsWith("--"))
  }, [catalog])
  const carry = useRef<Carry | null>(null)
  const [carried, setCarried] = useState<{ x: number; y: number; drop: Drop | null } | null>(null)
  const edge = useRef(listEdgeScroller()).current
  useEffect(() => () => edge.stop(), [edge])
  const endCarry = (drop: boolean) => {
    const c = carry.current
    carry.current = null
    edge.stop()
    const target = carried?.drop
    setCarried(null)
    if (!drop || !c?.moving || !target || target.before === c.row.id) return
    moveRow.run({ list: id, row: c.row.id, to: target.list, ...(target.before ? { before: target.before } : {}) })
  }
  const carrying = (row: ListRow) => ({
    onPointerDown: (e: PointerEvent<HTMLLIElement>) => {
      // 紙をずらす道具（ハンドなど）の間は行を運ばず、押したことを紙へ渡す（紙をずらす）
      if (e.button !== 0 || pans) return
      // 選び方は rows.ts の rowPress。ほかの物を選んでいて足す押しなら、リストを押したことにして紙へ渡す（行はリストに置き換わる）
      const additive = additivePressed(e)
      const at = readStage()
      const next = rowPress(
        at === NO_STAGE ? [] : at.selection,
        rows.map(r => r.id),
        row.id,
        { additive },
      )
      if (next === "list") return
      e.stopPropagation()
      select(next)
      if (additive) return
      if (!moveRow.enabled || !canCarry({ props }, row)) return
      carry.current = {
        pointer: e.pointerId,
        row,
        start: { x: e.clientX, y: e.clientY },
        moving: false,
      }
    },
    onPointerMove: (e: PointerEvent<HTMLLIElement>) => {
      const c = carry.current
      if (c?.pointer !== e.pointerId) return
      if (!c.moving) {
        if (Math.hypot(e.clientX - c.start.x, e.clientY - c.start.y) < DRAG_START) return
        c.moving = true
        c.look = ghostLook(e.currentTarget, c.start.x, c.start.y, ghostNames, zoom)
        e.currentTarget.setPointerCapture(e.pointerId)
      }
      const { clientX: x, clientY: y } = e
      const follow = () => setCarried({ x, y, drop: dropAt(x, y, c.row.id, c.row.props.checked === true) })
      follow()
      edge.follow(x, y, follow)
    },
    onPointerUp: (e: PointerEvent<HTMLLIElement>) => {
      if (carry.current?.pointer === e.pointerId) endCarry(true)
    },
    onPointerCancel: () => endCarry(false),
  })
  const { select } = useActions()
  // ステージからは、選んでいる自分の行・紙をずらす道具の間か・倍率だけを読む（ほかの物の選択が変わっても描き直さない）。押したときの選び方は、そのときの選択で決める
  const picked = useStagePick(at => ({
    own: at === NO_STAGE ? [] : at.selection.filter(s => rows.some(r => r.id === s)),
    pans: at !== NO_STAGE && at.pans,
    zoom: at === NO_STAGE ? NO_STAGE : at.zoom,
  }))
  const readStage = useReadStageView()
  const selection = picked.own
  // 紙をずらす道具（ハンドなど）の間は、行を運ぶことも行の高さを変えることも、ダブルクリックで行の編集を開くこともしない（つまみも出さない）
  const pans = picked.pans
  const stretch = useRef<Stretch | null>(null)
  const [moved, setMoved] = useState(0) // 行の高さを変えているドラッグの、画面の上で動いた量
  const layout = listLayout(rows, size.w, props.checklist)
  // 高さを変えている途中の行は、一番近い行数の高さで描く
  const heightOf = (row: string, height: number) => {
    const st = stretch.current
    const paperZoom = picked.zoom
    if (!st || st.row !== row || typeof paperZoom !== "number") return height
    return rowHeight(linesFor(st.height + toPaperDelta({ zoom: paperZoom }, { x: 0, y: moved }).y))
  }
  const grip = (row: string, height: number) => ({
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      stretch.current = { pointer: e.pointerId, row, height, start: e.clientY }
      select([row])
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const st = stretch.current
      if (st?.pointer === e.pointerId) setMoved(e.clientY - st.start)
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      const st = stretch.current
      if (st?.pointer !== e.pointerId) return
      stretch.current = null
      setMoved(0)
      if (moved !== 0) stretchRow.run({ list: id, row, height: st.height, by: { x: 0, y: moved } })
    },
    onPointerCancel: () => {
      stretch.current = null
      setMoved(0)
    },
    onDoubleClick: (e: { stopPropagation(): void }) => e.stopPropagation(),
  })
  return (
    <div className={styles.frame} style={vars} data-theme={theme} data-list-frame>
      <div
        className={styles.list}
        style={listPaintVars(props.color) as CSSProperties}
        data-zebra={props.zebra}
        data-row-style={props.rowStyle}
      >
        <OneLineText
          as="div"
          className={styles.head}
          data-align={props.captionAlign}
          marks="rich"
          text={props.caption}
        />
        <div ref={rowsRef} className={styles.rows}>
          <ul
            className={styles.items}
            data-list-rows={id}
            data-gather={props.checklist ? props.checkedOrder : "none"}
            data-carrying={carried !== null}
            data-key-scope={LIST_ROWS_SCOPE}
            tabIndex={-1}
            aria-label={t("Rows of {name}", { name: props.caption })}
          >
            {shownOrder({ props }, rows).map(i => {
              const row = rows[i] as ListRow
              const look = layout[i]
              return (
                <li
                  key={row.id}
                  ref={anchor(row.id)}
                  className={styles.row}
                  data-row={row.id}
                  data-checked={row.props.checked === true}
                  data-selected={selection.includes(row.id)}
                  data-order={i}
                  data-done={props.checklist && props.checkedGray && row.props.checked === true}
                  data-carried={carried !== null && carry.current?.row.id === row.id}
                  {...carrying(row)}
                  style={{ height: heightOf(row.id, look?.height ?? 0) }}
                  onDoubleClick={e => {
                    if (pans) return
                    e.stopPropagation()
                    edit.run({ list: id, row: row.id })
                  }}
                  onContextMenu={e => openMenu(e, { list: id, row: row.id })}
                >
                  {props.checklist && (
                    <input
                      type="checkbox"
                      className={styles.check}
                      checked={row.props.checked === true}
                      disabled={!check.enabled}
                      aria-label={t("Check")}
                      {...inside}
                      onDoubleClick={e => e.stopPropagation()}
                      onChange={e => check.run({ list: id, row: row.id, checked: e.target.checked })}
                    />
                  )}
                  <RowFace row={row} look={look} />
                  {!pans && stretchRow.enabled && (
                    <div className={styles.grip} data-grip="row" {...grip(row.id, look?.height ?? 0)} />
                  )}
                </li>
              )
            })}
          </ul>
          {add.enabled && (props.addButton || rows.length === 0) && (
            <button
              type="button"
              className={styles.add}
              aria-label={t("Add row")}
              {...inside}
              onDoubleClick={e => e.stopPropagation()}
              onClick={() => add.run({ list: id })}
            >
              +
            </button>
          )}
        </div>
      </div>
      {carried && carry.current?.look && (
        <GhostArea>
          <Ghost
            row={carry.current.row}
            look={carry.current.look}
            x={carried.x}
            y={carried.y}
            checklist={props.checklist}
            lines={layout[rows.indexOf(carry.current.row)]}
            done={props.checklist && props.checkedGray && carry.current.row.props.checked === true}
          />
          {carried.drop && (
            <div
              className={styles.dropBar}
              data-drop-bar
              style={{ left: carried.drop.bar.x, top: carried.drop.bar.y - BAR_HALF, width: carried.drop.bar.w }}
            />
          )}
        </GhostArea>
      )}
    </div>
  )
}
