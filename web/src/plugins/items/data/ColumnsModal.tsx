// データの編集の列の設定: データの編集の上に重ねるモーダル（base の ModalForm）。列ごとの行に、並べ替えのつまみ（⋮⋮。上下にドラッグ）・名前・型・（数の列だけ）空を 0 にするか・消す ×、
// 下に「＋ 列を足す」。決めると、編集中の下書きに当てはめる（draft.ts の applyColumns。ブックに書くのはデータの編集の確定）。
// 文字の列を数の列にするのは、どのセルも数として読めるときだけ（読めなければ、その列に理由を出して決めない）。並べ替えの途中の位置はこのビューに持つ
import { type PointerEvent, useRef, useState } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { ModalForm, Problem, TextField } from "../../base/ui"
import styles from "./DataDialog.module.css"
import { applyColumns, type ColumnPlan, insertRow } from "./draft"
import { type GridState, selectCell } from "./grid"
import { kit } from "./kit"
import { type ColumnType, MAX_COLUMNS } from "./table"

// 列の設定の行の高さ（ドラッグで動いた行の数を、動いた量から数える）
const ROW_HEIGHT = 36

// 並べている列 1 つ（key は並べ替えの間も変わらない、このモーダルの中の名前）
type PlanRow = ColumnPlan & { key: number }

export function ColumnsModal({
  grid,
  set,
  onClose,
}: {
  grid: GridState
  set: (g: GridState) => void
  onClose: () => void
}) {
  const t = useMessages(kit)
  const nextKey = useRef(grid.draft.columns.length)
  const [plan, setPlan] = useState<PlanRow[]>(() =>
    grid.draft.columns.map((c, i) => ({
      key: i,
      from: i,
      name: c.name,
      type: c.type,
      ...(c.emptyAsZero === false ? { emptyAsZero: false as const } : {}),
    })),
  )
  const [bad, setBad] = useState<number | null>(null) // 数の列にできなかった列の key
  const [drag, setDrag] = useState<{ key: number; startY: number; from: number } | null>(null)
  const edit = (key: number, change: Partial<ColumnPlan>) => {
    setPlan(p => p.map(r => (r.key === key ? { ...r, ...change } : r)))
    if (key === bad) setBad(null)
  }
  const ok = () => {
    const done = applyColumns(grid.draft, grid.axes, plan)
    if (typeof done === "number") {
      setBad(plan[done]?.key ?? null)
      return
    }
    // 列があれば、行を 1 つは持つ（足した行に打てるように）
    const draft = done.draft.columns.length > 0 && done.draft.rows.length === 0 ? insertRow(done.draft, 0) : done.draft
    set(selectCell({ ...grid, draft, axes: done.axes, changed: true }, grid.cell.row, grid.cell.col))
    onClose()
  }
  // つまみを押して上下に動かすと、動いた行の数だけ列を動かす
  const grab = (e: PointerEvent<HTMLElement>, key: number) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ key, startY: e.clientY, from: plan.findIndex(r => r.key === key) })
  }
  const move = (e: PointerEvent<HTMLElement>) => {
    if (!drag) return
    const to = Math.max(0, Math.min(plan.length - 1, drag.from + Math.round((e.clientY - drag.startY) / ROW_HEIGHT)))
    const at = plan.findIndex(r => r.key === drag.key)
    if (to === at) return
    setPlan(p => {
      const moving = p[at]
      if (!moving) return p
      const rest = p.filter((_, i) => i !== at)
      return [...rest.slice(0, to), moving, ...rest.slice(to)]
    })
  }
  return (
    <ModalForm title={t("Column settings")} ok={t("OK")} cancel={t("Cancel")} ready onOk={ok} onCancel={onClose}>
      <ul className={styles.columns}>
        {plan.map(r => (
          <li key={r.key} data-dragging={drag?.key === r.key}>
            <button
              type="button"
              className={styles.grip}
              tabIndex={-1}
              aria-label={t("Move column")}
              onPointerDown={e => grab(e, r.key)}
              onPointerMove={move}
              onPointerUp={() => setDrag(null)}
              onPointerCancel={() => setDrag(null)}
            >
              ⋮⋮
            </button>
            <TextField
              className={styles.columnName}
              aria-label={t("Column name")}
              value={r.name}
              onChange={e => edit(r.key, { name: e.target.value })}
            />
            <select
              aria-label={t("Column type")}
              value={r.type}
              onChange={e => edit(r.key, { type: e.target.value as ColumnType })}
            >
              <option value="number">{t("Number")}</option>
              <option value="text">{t("Text")}</option>
            </select>
            <label className={styles.zero} data-hidden={r.type !== "number"}>
              <input
                type="checkbox"
                checked={r.emptyAsZero !== false}
                disabled={r.type !== "number"}
                onChange={e => {
                  const { emptyAsZero: _, ...rest } = r
                  setPlan(p =>
                    p.map(x => (x.key === r.key ? (e.target.checked ? rest : { ...rest, emptyAsZero: false }) : x)),
                  )
                }}
              />
              {t("Empty is 0")}
            </label>
            <button
              type="button"
              className={styles.remove}
              aria-label={t("Remove column")}
              onClick={() => setPlan(p => p.filter(x => x.key !== r.key))}
            >
              ×
            </button>
            {bad === r.key && <Problem>{t("Some cells are not numbers")}</Problem>}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className={styles.add}
        disabled={plan.length >= MAX_COLUMNS}
        onClick={() => {
          const key = nextKey.current++
          setPlan(p => [...p, { key, from: null, name: t("Column {n}", { n: p.length + 1 }), type: "number" }])
        }}
      >
        ＋ {t("Add column")}
      </button>
    </ModalForm>
  )
}
