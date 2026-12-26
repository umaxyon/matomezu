// 編集のダイアログの、表のセルのビジュアルを選ぶ所: 列を選び、その列のビジュアルを文字・バッジ・星から選ぶ（選んだだけでは変えない）。
// バッジは値の種類が BADGE_VALUES_MAX を超える列では、星は数の列でなければ選べない。列を替えても、ほかの列のビジュアルはそのまま。文字に戻すとその列の設定も消す。
// バッジなら、列にある値を表と同じバッジの見た目のチップで横に並べ、チップを押すと色を選ぶ吹き出し（色なしと文字の色）を出す。
// 星なら、星の数・刻み・色と、値の数を星の右に出すかを並べる
import { useCallback, useRef, useState } from "react"
import { useCoreCatalog, useMessages } from "../../../../plugin-api/ui"
import { STAR_COUNT, STAR_STEPS, type StarStep, textColorId, textColorRef } from "../../../base"
import {
  Bubble,
  type BubbleAt,
  belowOf,
  ColorPicker,
  controlClass,
  EmojiText,
  Field,
  NO_COLOR,
  NO_SWATCHES,
  usePageTheme,
  useSwatches,
  useTextColorHex,
} from "../../../base/ui"
import type { Draft } from "../dataset/draft"
import { kit } from "../kit"
import type { AxesDraft } from "./axes-draft"
import { type CellVisual, DATA_STAR_FILL, type StarsVisual } from "./chart"
import styles from "./ViewFields.module.css"

// バッジにできる列の、値の種類の上限
const BADGE_VALUES_MAX = 12
// 選べるビジュアル（text は何も書かない列）
const VISUALS = ["text", "badge", "stars"] as const
type VisualKind = (typeof VISUALS)[number]
const VISUAL_TITLES = { text: "Text", badge: "Badges", stars: "Stars" } as const satisfies Record<VisualKind, string>
const STEP_TITLES = { whole: "Per star", half: "Up to half" } as const satisfies Record<StarStep, string>

// 選べる星の数
const COUNTS = Array.from({ length: STAR_COUNT.max - STAR_COUNT.min + 1 }, (_, i) => STAR_COUNT.min + i)

// 列 col にある値（空でないセルの文字。表の順で重ねない）
const valuesOf = (draft: Draft, col: number): string[] => [
  ...new Set(draft.rows.map(r => r.cells[col] ?? "").filter(v => v !== "")),
]

// 新しく選んだビジュアルの既定
const STARS_DEFAULT: StarsVisual = { visual: "stars", max: STAR_COUNT.default, step: "whole", valueShown: "hidden" }
const fresh = (kind: Exclude<VisualKind, "text">): CellVisual =>
  kind === "badge" ? { visual: "badge", colors: {} } : STARS_DEFAULT

export function CellVisualFields({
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
    const first = Object.keys(axes.cellVisuals)[0]
    return first === undefined ? null : Number(first)
  })
  const visual = editing === null ? undefined : axes.cellVisuals[editing]
  const set = (col: number, next: CellVisual | null) => {
    const { [col]: _, ...rest } = axes.cellVisuals
    onChange({ ...axes, cellVisuals: next === null ? rest : { ...rest, [col]: next } })
  }
  const choose = (col: number, kind: VisualKind) => {
    if (kind === (axes.cellVisuals[col]?.visual ?? "text")) return
    set(col, kind === "text" ? null : fresh(kind))
  }
  // 列 col で選べないビジュアル
  const unusable = (col: number, kind: VisualKind): boolean =>
    (kind === "badge" && valuesOf(draft, col).length > BADGE_VALUES_MAX) ||
    (kind === "stars" && draft.columns[col]?.type !== "number")
  return (
    <div className={styles.badges}>
      <div className={styles.badgeColumn}>
        <Field label={t("Column")}>
          {id => (
            <select
              id={id}
              className={controlClass}
              value={editing === null ? "" : String(editing)}
              onChange={e => setEditing(e.target.value === "" ? null : Number(e.target.value))}
            >
              <option value="">{t("Choose a column")}</option>
              {draft.columns.map((c, i) => {
                const v = axes.cellVisuals[i]?.visual
                return (
                  <option key={c.id ?? i} value={i}>
                    {v === undefined ? c.name : t("{name} ({visual})", { name: c.name, visual: t(VISUAL_TITLES[v]) })}
                  </option>
                )
              })}
            </select>
          )}
        </Field>
        <fieldset className={styles.visuals} disabled={editing === null}>
          <legend className={styles.visualsName}>{t("Visual")}</legend>
          {VISUALS.map(kind => (
            <label key={kind} className={styles.visual}>
              <input
                type="radio"
                name="cell-visual"
                checked={editing !== null && (visual?.visual ?? "text") === kind}
                disabled={editing !== null && unusable(editing, kind)}
                onChange={() => editing !== null && choose(editing, kind)}
              />
              {t(VISUAL_TITLES[kind])}
            </label>
          ))}
        </fieldset>
      </div>
      {editing !== null && visual?.visual === "badge" && (
        <div className={styles.chips}>
          {valuesOf(draft, editing).map(v => (
            <BadgeChip
              key={v}
              value={v}
              color={visual.colors[v]}
              onPick={color => {
                const { [v]: _, ...rest } = visual.colors
                set(editing, { ...visual, colors: color === null ? rest : { ...rest, [v]: color } })
              }}
            />
          ))}
        </div>
      )}
      {editing !== null && visual?.visual === "stars" && (
        <StarsFields key={editing} stars={visual} onChange={next => set(editing, next)} />
      )}
    </div>
  )
}

// 星の列の設定: 星の数・刻み・色・値の数を出すか
function StarsFields({ stars, onChange }: { stars: StarsVisual; onChange: (s: StarsVisual) => void }) {
  const t = useMessages(kit)
  const swatches = useSwatches(usePageTheme(), DATA_STAR_FILL)
  return (
    <div className={styles.starFields}>
      <Field label={t("Number of stars")}>
        {id => (
          <select
            id={id}
            className={controlClass}
            value={stars.max}
            onChange={e => onChange({ ...stars, max: Number(e.target.value) })}
          >
            {COUNTS.map(n => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={t("Step")}>
        {id => (
          <select
            id={id}
            className={controlClass}
            value={stars.step}
            onChange={e => onChange({ ...stars, step: e.target.value as StarStep })}
          >
            {STAR_STEPS.map(s => (
              <option key={s} value={s}>
                {t(STEP_TITLES[s])}
              </option>
            ))}
          </select>
        )}
      </Field>
      {swatches !== NO_SWATCHES && (
        <Field label={t("Color")}>
          {id => (
            <ColorPicker
              id={id}
              label={t("Color")}
              value={stars.color ?? NO_COLOR}
              palette={swatches.palette}
              none={swatches.none}
              onChange={c => {
                const { color: _, ...rest } = stars
                onChange(c === NO_COLOR ? rest : { ...rest, color: c })
              }}
            />
          )}
        </Field>
      )}
      <label className={styles.badgeOn}>
        <input
          type="checkbox"
          checked={stars.valueShown === "shown"}
          onChange={e => onChange({ ...stars, valueShown: e.target.checked ? "shown" : "hidden" })}
        />
        {t("Show the value")}
      </label>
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
        <EmojiText text={value} />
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
