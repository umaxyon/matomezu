// 試験の進み: 試験中に、試験会場の結果の表の所へ出す、全部の試験項目の一覧。終わった項目には取れた点、進み中の項目には頼んでからの秒数を出す
import { useState } from "react"
import { useMessages, useRecordedCalls, useSettings } from "../../plugin-api/ui"
import { numberText } from "../base"
import { pointsOf, progressMarkOf, refusalsOf } from "./grade"
import { useEverySecond } from "./hooks"
import { ItemRow } from "./ItemRow"
import { ITEM_RULES, TRIAL_ITEMS } from "./items"
import { kit } from "./kit"
import styles from "./TrialVenue.module.css"
import type { Trial } from "./trial"

export function TrialProgressList({ trial }: { trial: Trial }) {
  const t = useMessages(kit)
  const run = { progress: trial.progress, refusals: refusalsOf(trial.progress, useRecordedCalls(trial.id)) }
  return (
    <>
      <p className={styles.heading}>
        <b>{t("Progress of the trial")}</b>
      </p>
      <ul className={styles.items} aria-label={t("Progress of the trial")}>
        {TRIAL_ITEMS.map(item => {
          const mark = progressMarkOf(run, item)
          const askedAt = run.progress[item]?.askedAt
          return (
            <ItemRow key={item} run={run} item={item} mark={mark}>
              {mark === "working"
                ? askedAt !== undefined && <Seconds since={askedAt} />
                : mark !== "waiting" &&
                  t("{got} / {points} points", { got: pointsOf(run, item), points: ITEM_RULES[item].points })}
            </ItemRow>
          )
        })}
      </ul>
    </>
  )
}

// 時点 since からの秒数。始めた窓の時計が進んでいれば 0 秒とする
export function Seconds({ since }: { since: string }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const [now, setNow] = useState(() => Date.now())
  useEverySecond(() => setNow(Date.now()))
  const passed = Math.max(0, Math.floor((now - Date.parse(since)) / 1000))
  return t("{seconds} s", { seconds: numberText(passed, lang) })
}
