// タブの並びと、選んだタブの中身を出す形。中身だけがスクロールする。place が left（既定）なら、左にタブを縦に並べ、右に見出しと中身を出す（設定画面・プロジェクト設定など）。
// top なら、上にタブを横に並べ、下に中身だけを出す（基本設定のダイアログ）。どのタブを選んでいるかは使う側が持つ（selected が tabs に無ければ先頭）。要素の id は置いた所ごとに振る。
// タブごとに画面区画を名乗らせるなら、children を ScreenRegion で包む（stand/ScreenRegion.tsx）
import { type ReactNode, useId } from "react"
import styles from "./SideTabs.module.css"

export interface SideTab {
  id: string
  title: string // 見出しにも使う（訳した文）
}

export function SideTabs({
  tabs,
  selected,
  onSelect,
  place = "left",
  children,
}: {
  tabs: readonly SideTab[]
  place?: "left" | "top"
  selected: string
  onSelect: (id: string) => void
  children: ReactNode // 選んだタブの中身
}) {
  const shown = tabs.find(t => t.id === selected) ?? tabs[0]
  const base = useId()
  const tabId = (tab: string) => `${base}-tab-${tab}`
  const panelId = `${base}-panel`
  return (
    <div className={styles.frame} data-place={place}>
      <div className={styles.tabs} role="tablist" aria-orientation={place === "left" ? "vertical" : "horizontal"}>
        {tabs.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={tabId(t.id)}
            aria-selected={t.id === shown?.id}
            aria-controls={panelId}
            className={styles.tab}
            data-title={t.title}
            onClick={() => onSelect(t.id)}
          >
            {t.title}
          </button>
        ))}
      </div>
      {shown && (
        <section id={panelId} role="tabpanel" aria-labelledby={tabId(shown.id)} className={styles.panel}>
          {place === "left" && <h3 className={styles.title}>{shown.title}</h3>}
          {children}
        </section>
      )}
    </div>
  )
}
