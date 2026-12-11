// 編集のダイアログの、表のバッジを選ぶ所: 直す列（なしか列。値の種類が BADGE_VALUES_MAX を超える列は選べない）を選ぶと、
// その列はバッジの列になり、列にある値を表と同じバッジの見た目のチップで横に並べる。チップを押すと色を選ぶ吹き出し（色なしと文字の色）を出す。
// 直す列を替えても、ほかの列のバッジはそのまま。「バッジをやめる」で直している列をバッジの列から外す
import { useCallback, useRef, useState } from "react"
import { useCoreCatalog, useMessages } from "../../../../plugin-api/ui"
import { textColorId, textColorRef } from "../../../base"
import { Bubble, type BubbleAt, belowOf, controlClass, Field, useTextColorHex } from "../../../base/ui"
import type { Draft } from "../dataset/draft"
import { kit } from "../kit"
import type { AxesDraft } from "./axes-draft"
import styles from "./ViewFields.module.css"

// バッジにできる列の、値の種類の上限
const BADGE_VALUES_MAX = 12

// 列 col にある値（空でないセルの文字。表の順で重ねない）
const valuesOf = (draft: Draft, col: number): string[] => [
  ...new Set(draft.rows.map(r => r.cells[col] ?? "").filter(v => v !== "")),
]

export function BadgeFields({
  draft,
  axes,
  onChange,
}: {
  draft: Draft
  axes: AxesDraft
  onChange: (a: AxesDraft) => void
}) {
  const t = useMessages(kit)
  const [editing, setEditing] = useState<number | null>(() => {
    const first = Object.keys(axes.badges)[0]
    return first === undefined ? null : Number(first)
  })
  const choose = (col: number | null) => {
    setEditing(col)
    if (col !== null && axes.badges[col] === undefined) onChange({ ...axes, badges: { ...axes.badges, [col]: {} } })
  }
  const stop = (col: number) => {
    const { [col]: _, ...rest } = axes.badges
    onChange({ ...axes, badges: rest })
    setEditing(null)
  }
  const paint = (col: number, value: string, color: string | null) => {
    const { [value]: _, ...rest } = axes.badges[col] ?? {}
    onChange({ ...axes, badges: { ...axes.badges, [col]: color === null ? rest : { ...rest, [value]: color } } })
  }
  const values = editing === null ? [] : valuesOf(draft, editing)
  return (
    <div className={styles.badges}>
      <Field label={t("Badges")}>
        {id => (
          <select
            id={id}
            className={controlClass}
            value={editing === null ? "" : String(editing)}
            onChange={e => choose(e.target.value === "" ? null : Number(e.target.value))}
          >
            <option value="">{t("None")}</option>
            {draft.columns.map((c, i) => (
              <option key={c.id ?? i} value={i} disabled={valuesOf(draft, i).length > BADGE_VALUES_MAX}>
                {axes.badges[i] === undefined ? c.name : t("{name} (badges)", { name: c.name })}
              </option>
            ))}
          </select>
        )}
      </Field>
      {editing !== null && (
        <div className={styles.chips}>
          {values.map(v => (
            <BadgeChip key={v} value={v} color={axes.badges[editing]?.[v]} onPick={color => paint(editing, v, color)} />
          ))}
          <button type="button" className={styles.stop} onClick={() => stop(editing)}>
            {t("Stop badges")}
          </button>
        </div>
      )}
    </div>
  )
}

// 値 value のチップ（表のバッジと同じ見た目）。押すと、色なしと文字の色から選ぶ吹き出しを出す（color は文字の色の名前。無ければ色なし）
function BadgeChip({
  value,
  color,
  onPick,
}: {
  value: string
  color: string | undefined
  onPick: (color: string | null) => void
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const hex = useTextColorHex()
  const [at, setAt] = useState<BubbleAt | undefined>()
  const button = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setAt(undefined), [])
  const now = color === undefined ? undefined : textColorId(color)
  const choices = [
    { id: undefined, title: t("No color") },
    ...[...catalog.textColors.values()].map(c => ({ id: c.id as string | undefined, title: t(c.title) })),
  ]
  const fill = (id: string | undefined) => (id === undefined ? undefined : { background: hex(id) })
  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.chip}
        style={fill(now)}
        aria-haspopup="menu"
        aria-expanded={at !== undefined}
        data-color={now ?? ""}
        onClick={() => setAt(a => (a !== undefined || !button.current ? undefined : belowOf(button.current)))}
      >
        {value}
      </button>
      {at && (
        <Bubble at={at} onClose={close} role="menu">
          <div className={styles.menu}>
            {choices.map(c => (
              <button
                key={c.id ?? ""}
                type="button"
                role="menuitemradio"
                aria-checked={c.id === now}
                className={styles.menuItem}
                onClick={() => {
                  close()
                  onPick(c.id === undefined ? null : textColorRef(c.id))
                }}
              >
                <span className={styles.swatch} style={fill(c.id)} />
                {c.title}
              </button>
            ))}
          </div>
        </Bubble>
      )}
    </>
  )
}
