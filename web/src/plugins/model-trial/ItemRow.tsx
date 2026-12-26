// 試験項目 1 行: 印と名前、右に点か経過時間、下につまずいた訳（催促と断り。断りの文は、AI に返した英語のまま）。試験の進みと、結果の中身が使う
import type { ReactNode } from "react"
import { useMessages } from "../../plugin-api/ui"
import type { ProgressMark } from "./grade"
import type { TrialItem } from "./items"
import { kit } from "./kit"
import { MarkSign } from "./MarkSign"
import styles from "./TrialVenue.module.css"
import type { TrialRun } from "./trial"
import { ITEM_WORDS } from "./words"

export function ItemRow({
  run,
  item,
  mark,
  children,
}: {
  run: Pick<TrialRun, "progress" | "refusals">
  item: TrialItem
  mark: ProgressMark
  children?: ReactNode
}) {
  const t = useMessages(kit)
  return (
    <li data-mark={mark} {...(mark === "working" ? { "aria-current": "step" as const } : {})}>
      <MarkSign mark={mark} />
      <span>{t(ITEM_WORDS[item].long)}</span>
      <span className={styles.points}>{children}</span>
      {run.progress[item]?.nudgedAt !== undefined && (
        <p className={styles.stumble}>
          {t(mark === "working" ? "It was nudged. Waiting for the answer" : "It was nudged once")}
        </p>
      )}
      {run.refusals[item]?.map((r, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 残した断りは並びが変わらず、同じ断りが 2 つあることもある
        <p key={i} className={styles.stumble}>
          {t("Refused: {operation}", { operation: r.operation })}
          <span>{r.detail ?? r.reason}</span>
        </p>
      ))}
    </li>
  )
}
