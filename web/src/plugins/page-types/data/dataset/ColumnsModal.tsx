// 表の列の設定: データセットのページかデータの編集の上に重ねるモーダル（base の ModalForm）。列ごとの行に、並べ替えのつまみ（上下にドラッグ。base の useGripDrag）・名前・型・（数の列だけ）空を 0 にするか・消す ×、
// 下に「＋ 列を足す」。決めると、開いた所が列の並びを当てはめる（onApply）。
// 文字の列を数の列にするのは、どのセルも数として読めるときだけ（読めなければ、その列に理由を出して決めない）
import { useRef, useState } from "react"
import { useMessages } from "../../../../plugin-api/ui"
import { moved } from "../../../base"
import { Grip, ModalForm, OneLineText, Problem, TextField, useGripDrag } from "../../../base/ui"
import { kit } from "../kit"
import { ColumnTypeFields } from "./ColumnTypeFields"
import styles from "./DataDialog.module.css"
import { type ColumnPlan, type DraftColumn, kindOf, withKind } from "./draft"
import { MAX_COLUMNS } from "./table"

// 並べている列 1 つ（key は並べ替えの間も変わらない、このモーダルの中の名前）
type PlanRow = ColumnPlan & { key: number }

// columns は今の列。onApply は列の並び plan を当てはめ、数の列にできない列があれば、その plan の位置を返す（当てはめたら null。閉じる）
export function ColumnsModal({
  columns,
  onApply,
  onClose,
}: {
  columns: readonly DraftColumn[]
  onApply: (plan: readonly ColumnPlan[]) => number | null
  onClose: () => void
}) {
  const t = useMessages(kit)
  const nextKey = useRef(columns.length)
  const [plan, setPlan] = useState<PlanRow[]>(() =>
    columns.map((c, i) => ({
      key: i,
      from: i,
      name: c.name,
      type: c.type,
      ...(c.required === true ? { required: true as const } : {}),
    })),
  )
  const [bad, setBad] = useState<number | null>(null) // 数の列にできなかった列の key
  // つまみのドラッグで、離した行の位置へ動かす（行の名前は key の文字）
  const order = plan.map(r => String(r.key))
  const { dragRowProps, gripProps, ghost, markClass } = useGripDrag(
    (dragging, over) =>
      setPlan(p => {
        const from = p.find(r => String(r.key) === dragging)
        const to = p.find(r => String(r.key) === over)
        return from && to ? moved(p, from, to) : p
      }),
    order,
    key => <OneLineText text={plan.find(r => String(r.key) === key)?.name ?? ""} />,
  )
  const edit = (key: number, change: Partial<ColumnPlan>) => {
    setPlan(p => p.map(r => (r.key === key ? { ...r, ...change } : r)))
    if (key === bad) setBad(null)
  }
  const ok = () => {
    const done = onApply(plan)
    if (done !== null) {
      setBad(plan[done]?.key ?? null)
      return
    }
    onClose()
  }
  return (
    <ModalForm title={t("Column settings")} ok={t("OK")} cancel={t("Cancel")} ready onOk={ok} onCancel={onClose}>
      <ul className={styles.columns}>
        {plan.map(r => (
          <li key={r.key} className={markClass} {...dragRowProps(String(r.key))}>
            <Grip {...gripProps(String(r.key))} />
            <TextField
              className={styles.columnName}
              aria-label={t("Column name")}
              value={r.name}
              onChange={e => edit(r.key, { name: e.target.value })}
            />
            <ColumnTypeFields kind={kindOf(r)} onChange={kind => edit(r.key, withKind(r, kind))} />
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
      {ghost}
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
