// 編集のダイアログの、数字のカードを選ぶ所: 出す行（最後の行か、項目の列の値で選ぶ行）と項目の列、
// 値の列ごとの行（出すかのチェックボックス・単位・前の行との差）。値の列が多ければ、行の並びの中でスクロールする。
// 差は、文でなく、上がったとき・下がったときの印（▲上昇 ▼下降）を実際の色で描いた選択肢から選ぶ（DeltaPicker）
import { useCallback, useRef, useState } from "react"
import { useMessages } from "../../../../plugin-api/ui"
import { textColorId } from "../../../base"
import {
  Bubble,
  type BubbleAt,
  belowOf,
  controlClass,
  Field,
  OneLineText,
  TextField,
  useScreenRegionRef,
  useTextColorHex,
} from "../../../base/ui"
import type { Draft } from "../dataset/draft"
import { kit } from "../kit"
import { type AxesDraft, toggleValue } from "./axes-draft"
import { CARD_DELTAS, CARD_UNIT_MAX, type CardDelta } from "./chart"
import styles from "./ViewFields.module.css"

const indexValue = (i: number | null) => (i === null ? "" : String(i))
const indexOf = (v: string) => (v === "" ? null : Number(v))

export function CardFields({
  draft,
  axes,
  onChange,
}: {
  draft: Draft
  axes: AxesDraft
  onChange: (a: AxesDraft) => void
}) {
  const t = useMessages(kit)
  const columns = draft.columns.map((c, i) => ({ ...c, i }))
  const numbers = columns.filter(c => c.type === "number")
  // 行の名前: 項目の列のセル（無ければ行の番号）
  const rowName = (row: number) => {
    const cell = axes.x === null ? undefined : draft.rows[row]?.cells[axes.x]
    return cell === undefined || cell === "" ? t("Row {n}", { n: row + 1 }) : cell
  }
  const look = (col: number, next: Partial<AxesDraft["looks"][number]>) =>
    onChange({ ...axes, looks: { ...axes.looks, [col]: { ...axes.looks[col], ...next } } })
  return (
    <>
      <Field label={t("Items")}>
        {id => (
          <select
            id={id}
            className={controlClass}
            value={indexValue(axes.x)}
            onChange={e => onChange({ ...axes, x: indexOf(e.target.value) })}
          >
            <option value="">{t("None")}</option>
            {columns.map(c => (
              <option key={c.i} value={c.i}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={t("Row shown")}>
        {id => (
          <select
            id={id}
            className={controlClass}
            value={indexValue(axes.cardRow)}
            onChange={e => onChange({ ...axes, cardRow: indexOf(e.target.value) })}
          >
            <option value="">{t("Last row")}</option>
            {draft.rows.map((r, row) => (
              <option key={r.id ?? row} value={row}>
                {rowName(row)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <fieldset className={styles.cardValues}>
        <legend>{t("Values")}</legend>
        <div ref={useScreenRegionRef(kit.name("chart-card-values"))} className={styles.cardList}>
          {numbers.map(c => {
            const on = axes.values.includes(c.i)
            const l = axes.looks[c.i] ?? {}
            return (
              <div key={c.i} className={styles.cardRow} data-column={c.i}>
                <label className={styles.cardName}>
                  <input type="checkbox" checked={on} onChange={() => onChange(toggleValue(axes, c.i))} />
                  <OneLineText text={c.name} />
                </label>
                <TextField
                  className={controlClass}
                  aria-label={t("Unit of {name}", { name: c.name })}
                  placeholder={t("Unit")}
                  maxLength={CARD_UNIT_MAX}
                  disabled={!on}
                  value={l.unit ?? ""}
                  onChange={e => look(c.i, { unit: e.target.value })}
                />
                <DeltaPicker
                  label={t("Change of {name}", { name: c.name })}
                  value={l.delta ?? "none"}
                  disabled={!on}
                  onPick={delta => look(c.i, { delta })}
                />
              </div>
            )
          })}
        </div>
      </fieldset>
    </>
  )
}

// 差の選択肢の見た目: 出さない（文）か、▲上昇 ▼下降 を、良い向きを success・悪い向きを error の色で
function DeltaSample({ delta }: { delta: CardDelta }) {
  const t = useMessages(kit)
  const hex = useTextColorHex()
  if (delta === "none") return <span>{t("Not shown")}</span>
  const color = (name: "success" | "error") => hex(textColorId(name))
  const up = delta === "up-good" ? "success" : "error"
  const down = delta === "up-good" ? "error" : "success"
  return (
    <span className={styles.deltaSample}>
      <span style={{ color: color(up) }}>{t("▲Up")}</span>
      <span style={{ color: color(down) }}>{t("▼Down")}</span>
    </span>
  )
}

function DeltaPicker({
  label,
  value,
  disabled,
  onPick,
}: {
  label: string
  value: CardDelta
  disabled: boolean
  onPick: (d: CardDelta) => void
}) {
  const [at, setAt] = useState<BubbleAt | undefined>()
  const button = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setAt(undefined), [])
  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.opener}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={at !== undefined}
        disabled={disabled}
        data-delta={value}
        onClick={() => setAt(a => (a !== undefined || !button.current ? undefined : belowOf(button.current)))}
      >
        <DeltaSample delta={value} />
        <span aria-hidden="true">▾</span>
      </button>
      {at && (
        <Bubble at={at} onClose={close} role="menu">
          <div className={styles.menu}>
            {CARD_DELTAS.map(d => (
              <button
                key={d}
                type="button"
                role="menuitemradio"
                aria-checked={d === value}
                className={styles.menuItem}
                data-delta={d}
                onClick={() => {
                  close()
                  onPick(d)
                }}
              >
                <DeltaSample delta={d} />
              </button>
            ))}
          </div>
        </Bubble>
      )}
    </>
  )
}
