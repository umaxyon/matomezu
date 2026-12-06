// 上にタブを横に並べ、下に選んだタブの中身を出す形（設定のダイアログなど）。下の中身だけがスクロールする。
// どのタブを選んでいるかは使う側が持つ（selected が tabs に無ければ先頭）。要素の id は置いた所ごとに振る
import { type ReactNode, useId } from "react"
import type { SideTab } from "./SideTabs"
import styles from "./TopTabs.module.css"

export function TopTabs({
  tabs,
  selected,
  onSelect,
  children,
}: {
  tabs: readonly SideTab[]
  selected: string
  onSelect: (id: string) => void
  children: ReactNode // 選んだタブの中身
}) {
  const shown = tabs.find(t => t.id === selected) ?? tabs[0]
  const base = useId()
  const tabId = (tab: string) => `${base}-tab-${tab}`
  const panelId = `${base}-panel`
  return (
    <div className={styles.frame}>
      <div className={styles.tabs} role="tablist" aria-orientation="horizontal">
        {tabs.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={tabId(t.id)}
            aria-selected={t.id === shown?.id}
            aria-controls={panelId}
            className={styles.tab}
            onClick={() => onSelect(t.id)}
          >
            {t.title}
          </button>
        ))}
      </div>
      {shown && (
        <section id={panelId} role="tabpanel" aria-labelledby={tabId(shown.id)} className={styles.panel}>
          {children}
        </section>
      )}
    </div>
  )
}
