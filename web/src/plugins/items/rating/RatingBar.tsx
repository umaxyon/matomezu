// 星の段階評価のバー（1 つだけ選んでいる間、形の上に立つ）: 色・刻み・値の数。どれも絵で、名前はポインタを置くと出る。
// 色は押すと色の見本が開き、刻みと値の数は、今の値の絵を押すと選べる物が下に開く（選ぶか外を押すと閉じる）。書けないときは押せない形で出す
import type { ReactNode } from "react"
import type { MessageKey } from "../../../plugin-api"
import { useCommand, useMessages } from "../../../plugin-api/ui"
import { STAR_STEPS, type StarStep } from "../../base"
import {
  ColorPicker,
  NO_COLOR,
  NO_SWATCHES,
  StandBar,
  StandBarChoice,
  type StandBarChoiceLook,
  StandBarDivider,
  usePageTheme,
  useSwatches,
} from "../../base/ui"
import { RATING_SET, type RatingChange } from "./commands"
import { kit } from "./kit"
import styles from "./RatingBar.module.css"
import { RATING_FILL, type RatingProps, VALUE_SHOWNS, withStep } from "./rating"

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
const STEP_LOOK: Record<StarStep, { label: MessageKey; icon: ReactNode }> = {
  whole: { label: kit.message("Per star"), icon: <span className={styles.glyph}>1</span> },
  half: { label: kit.message("Up to half"), icon: <span className={styles.glyph}>½</span> },
}
const NUMBER_LOOK: Record<ValueShown, { label: MessageKey; icon: ReactNode }> = {
  hidden: { label: kit.message("Number hidden"), icon: <span className={`${styles.glyph} ${styles.off}`}>#</span> },
  shown: { label: kit.message("Number shown"), icon: <span className={styles.glyph}>#</span> },
}

// 名前を訳した見え方（StandBarChoice に渡す）
const lookIn = <V extends string>(
  t: (key: MessageKey) => string,
  look: Readonly<Record<V, { label: MessageKey; icon: ReactNode }>>,
): Record<V, StandBarChoiceLook> =>
  Object.fromEntries(
    Object.entries<{ label: MessageKey; icon: ReactNode }>(look).map(([v, l]) => [v, { ...l, label: t(l.label) }]),
  ) as Record<V, StandBarChoiceLook>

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
  const change = (next: RatingChange) => set.run({ item, props: next })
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
      <StandBarChoice
        label={t("Step")}
        value={props.step}
        options={STAR_STEPS}
        look={lookIn(t, STEP_LOOK)}
        disabled={!set.enabled}
        onChoose={step => change(withStep(props, step))}
      />
      <StandBarChoice
        label={t("Number")}
        value={props.valueShown}
        options={VALUE_SHOWNS}
        look={lookIn(t, NUMBER_LOOK)}
        disabled={!set.enabled}
        onChoose={valueShown => change({ valueShown })}
      />
    </StandBar>
  )
}
