// The list for choosing a player in the start dialog
import { type RowChoice, RowChoices, Tip } from "matomezu/ui"
import type { Side } from "./game/rules"
import type { Look } from "./look"
import { StoneView } from "./StoneView"
import styles from "./ui.module.css"

// One choice of player (value is the chosen value, look is the name and bird, mark is the mark to the right of the name, disabled is not choosable), and the group for each host
type Option = { value: string; look: Look; mark?: string; hint?: string; disabled?: boolean }

export type Group = { heading: string; mark?: string; hint?: string; options: readonly Option[] }

// The mark (such as "?"). If there is a reason, show it in a bubble when pointed at
function MarkView({ mark, hint }: { mark: string; hint?: string }) {
  const view = <span className={styles.mark}>{mark}</span>
  return hint ? (
    <Tip text={hint} align="start">
      {view}
    </Tip>
  ) : (
    view
  )
}

// One vertical list for choosing a player (the heading, the heading for each host if there are two or more hosts, and rows of a disc picture and a name)
export function PlayerChoicesView({
  label,
  side,
  value,
  groups,
  onChange,
}: {
  label: string
  side: Side
  value: string
  groups: readonly Group[]
  onChange: (v: string) => void
}) {
  const rows = (options: readonly Option[]): RowChoice<string>[] =>
    options.map(o => ({
      value: o.value,
      label: o.look.name,
      icon: <StoneView side={side} look={o.look} size={22} />,
      aside: o.mark && <MarkView mark={o.mark} />,
      disabled: o.disabled,
    }))
  return (
    <div className={styles.choice}>
      <span className={styles.choiceLabel}>{label}</span>
      {groups.length > 1 ? (
        <RowChoices
          label={label}
          groups={groups.map(g => ({
            heading: g.heading,
            aside: g.mark && <MarkView mark={g.mark} hint={g.hint} />,
            options: rows(g.options),
          }))}
          value={value}
          onChange={onChange}
        />
      ) : (
        <RowChoices label={label} options={rows(groups[0]?.options ?? [])} value={value} onChange={onChange} />
      )}
    </div>
  )
}
