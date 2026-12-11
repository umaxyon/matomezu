// 星の段階評価のバー（1 つだけ選んでいる間、形の上に立つ）: 色・刻み・値の数。どれも絵で、名前はポインタを置くと出る。
// 色は押すと色の見本が開き、刻みと値の数は、今の値の絵を押すと選べる物が下に開く（選ぶか外を押すと閉じる）。書けないときは押せない形で出す
import { type ReactNode, useRef } from "react"
import type { MessageKey } from "../../../plugin-api"
import { useCommand, useMessages } from "../../../plugin-api/ui"
import {
  ColorPicker,
  NO_COLOR,
  NO_SWATCHES,
  StandBar,
  StandBarButton,
  StandBarDivider,
  useOpenUntilPressOutside,
  usePageTheme,
  useSwatches,
} from "../../base/ui"
import { RATING_SET } from "./commands"
import { kit } from "./kit"
import styles from "./RatingBar.module.css"
import { RATING_FILL, type RatingProps, STEPS, type Step, VALUE_SHOWNS, withStep } from "./rating"

type ValueShown = RatingProps["valueShown"]

// 色のボタンの絵（星）
const STAR_ICON = (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <polygon
      points="10,1 12.6,7 19,7.4 14.1,11.6 15.6,18 10,14.6 4.4,18 5.9,11.6 1,7.4 7.4,7"
      fill="currentColor"
      stroke="none"
    />
  </svg>
)
const STEP_LOOK: Record<Step, { label: MessageKey; icon: ReactNode }> = {
  whole: { label: kit.message("Step 1"), icon: <span className={styles.glyph}>1</span> },
  half: { label: kit.message("Step 0.5"), icon: <span className={styles.glyph}>½</span> },
}
const NUMBER_LOOK: Record<ValueShown, { label: MessageKey; icon: ReactNode }> = {
  hidden: { label: kit.message("Number hidden"), icon: <span className={`${styles.glyph} ${styles.off}`}>#</span> },
  shown: { label: kit.message("Number shown"), icon: <span className={styles.glyph}>#</span> },
}

// バーを押しても焦点を移さず、紙へも渡さない
const keep = (e: { preventDefault(): void; stopPropagation(): void }) => {
  e.preventDefault()
  e.stopPropagation()
}

export function RatingBar({ item, props }: { item: string; props: RatingProps }) {
  const t = useMessages(kit)
  const set = useCommand(RATING_SET.id)
  const swatches = useSwatches(usePageTheme(), RATING_FILL)
  if (!set.shown) return null
  const change = (next: Readonly<Record<string, unknown>>) => set.run({ item, props: next })
  return (
    <StandBar anchor={item} label={t("Star rating")} onPointerDown={keep} onMouseDown={keep}>
      {swatches !== NO_SWATCHES && (
        <ColorPicker
          label={t("Color")}
          icon={STAR_ICON}
          value={props.color ?? NO_COLOR}
          palette={swatches.palette}
          none={swatches.none}
          disabled={!set.enabled}
          onChange={c => change({ color: c === NO_COLOR ? null : c })}
        />
      )}
      <StandBarDivider />
      <Choice
        label={t("Step")}
        value={props.step}
        options={STEPS}
        look={STEP_LOOK}
        disabled={!set.enabled}
        onChoose={step => change(withStep(props, step))}
      />
      <Choice
        label={t("Number")}
        value={props.valueShown}
        options={VALUE_SHOWNS}
        look={NUMBER_LOOK}
        disabled={!set.enabled}
        onChoose={valueShown => change({ valueShown })}
      />
    </StandBar>
  )
}

// 今の値 value の絵を出し、押すと選べる物 options を下に開く
function Choice<V extends string>({
  label,
  value,
  options,
  look,
  disabled,
  onChoose,
}: {
  label: string
  value: V
  options: readonly V[]
  look: Record<V, { label: MessageKey; icon: ReactNode }>
  disabled: boolean
  onChoose(v: V): void
}) {
  const t = useMessages(kit)
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useOpenUntilPressOutside(ref)
  return (
    <div ref={ref} className={styles.choice}>
      <StandBarButton
        className={styles.opener}
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        {look[value].icon}
        <span className={styles.caret}>▾</span>
      </StandBarButton>
      {open && (
        <div className={styles.menu} role="menu" aria-label={label}>
          {options.map(v => (
            <button
              key={v}
              type="button"
              role="menuitemradio"
              aria-checked={v === value}
              className={styles.menuItem}
              onClick={() => {
                setOpen(false)
                if (v !== value) onChoose(v)
              }}
            >
              {t(look[v].label)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
