// 値の列 1 つの描き方を、棒と折れ線の絵の 2 つのボタンで選ぶ（押している方が今の描き方）
import { useMessages } from "../../../../plugin-api/ui"
import styles from "../dataset/DataDialog.module.css"
import { kit } from "../kit"
import { CHART_VIEW_TITLES, type SeriesChart } from "./chart"

const ICONS: Record<SeriesChart, React.ReactNode> = {
  bar: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 20V12h4v8zM11 20V6h4v14zM17 20v-6h4v6z" fill="currentColor" />
    </svg>
  ),
  line: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 18l6-7 5 3 7-9" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  ),
}

export function SeriesChartToggle({
  name,
  chart,
  onChange,
}: {
  name: string // 列の名前
  chart: SeriesChart
  onChange: (chart: SeriesChart) => void
}) {
  const t = useMessages(kit)
  return (
    <fieldset className={styles.seriesChart} aria-label={name}>
      {(["bar", "line"] as const).map(c => (
        <button
          key={c}
          type="button"
          aria-label={t(CHART_VIEW_TITLES[c])}
          title={t(CHART_VIEW_TITLES[c])}
          aria-pressed={chart === c}
          onClick={() => onChange(c)}
        >
          {ICONS[c]}
        </button>
      ))}
    </fieldset>
  )
}
