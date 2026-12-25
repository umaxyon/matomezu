// 結果の表: 1 行に、プログラム・モデル・effort の組 1 つの、最後の回。行を押すと、その下に項目ごとの点・断られた理由・前の回を開く。
// 長くなったら、表の中だけをスクロールする（見出しの行は残す）
import { Fragment } from "react"
import { useMessages, useSettings } from "../../plugin-api/ui"
import { dateTimeText } from "../base"
import { useScreenRegionRef } from "../base/ui"
import { markOf, pointsOf, scoreOf, verdictOf } from "./grade"
import { ItemRow } from "./ItemRow"
import { ITEM_RULES, TRIAL_ITEMS } from "./items"
import { kit } from "./kit"
import { MarkSign } from "./MarkSign"
import styles from "./TrialVenue.module.css"
import type { TrialRun } from "./trial"
import type { ResultRow } from "./venue"
import { ITEM_WORDS, VERDICT_WORDS } from "./words"

// どの行も開いていないときの値
export const NONE_OPEN: unique symbol = Symbol("none open")

export function ResultTable({
  rows,
  open,
  onOpen,
}: {
  rows: readonly ResultRow[]
  open: string | typeof NONE_OPEN // 開いている行の結果の id
  onOpen: (result: string | typeof NONE_OPEN) => void
}) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  return (
    <div ref={useScreenRegionRef(kit.name("trial-results"))} className={styles.scroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{t("Model")}</th>
            <th scope="col">{t("Score")}</th>
            {TRIAL_ITEMS.map(item => (
              <th key={item} scope="col">
                {t(ITEM_WORDS[item].short)}
              </th>
            ))}
            <th scope="col">{t("Tried on")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ result, run, score, present }) => {
            const opened = open === result.id
            return (
              <Fragment key={result.id}>
                <tr
                  className={styles.result}
                  data-present={present}
                  onClick={() => onOpen(opened ? NONE_OPEN : result.id)}
                >
                  <th scope="row">
                    <button type="button" className={styles.model} aria-expanded={opened}>
                      {result.model}
                    </button>
                    {present && <span className={styles.present}>{t("In a workroom now")}</span>}
                    <span className={styles.program}>
                      {[result.program, ...(result.effort === undefined ? [] : [result.effort])].join(" / ")}
                    </span>
                  </th>
                  <td className={styles.score}>{score}</td>
                  {TRIAL_ITEMS.map(item => (
                    <td key={item}>
                      <MarkSign mark={markOf(run, item)} />
                    </td>
                  ))}
                  <td className={styles.when}>
                    {dateTimeText(run.startedAt, lang)}
                    {result.runs.length > 1 && <span>{t("{count} times", { count: result.runs.length })}</span>}
                  </td>
                </tr>
                {opened && (
                  <tr>
                    <td colSpan={TRIAL_ITEMS.length + 3} className={styles.detail}>
                      <RunDetail run={run} />
                      <EarlierRuns runs={result.runs.filter(r => r !== run)} />
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// 1 回の中身: 判定と、項目ごとの印・取れた点・満点と、つまずいた訳
function RunDetail({ run }: { run: TrialRun }) {
  const t = useMessages(kit)
  return (
    <>
      <p className={styles.verdict}>{t(VERDICT_WORDS[verdictOf(run)])}</p>
      <ul className={styles.items}>
        {TRIAL_ITEMS.map(item => (
          <ItemRow key={item} run={run} item={item} mark={markOf(run, item)}>
            {t("{got} / {points} points", { got: pointsOf(run, item), points: ITEM_RULES[item].points })}
          </ItemRow>
        ))}
      </ul>
      <p className={styles.limits}>{t("One run. Git and talks between AIs are not tried.")}</p>
    </>
  )
}

function EarlierRuns({ runs }: { runs: readonly TrialRun[] }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  if (runs.length === 0) return null
  return (
    <>
      <p className={styles.verdict}>{t("Other runs")}</p>
      <ul className={styles.items}>
        {runs.map(run => (
          <li key={run.startedAt}>
            <span>{dateTimeText(run.startedAt, lang)}</span>
            <span>{t(VERDICT_WORDS[verdictOf(run)])}</span>
            <span className={styles.points}>{scoreOf(run)}</span>
          </li>
        ))}
      </ul>
    </>
  )
}
