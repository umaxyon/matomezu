// 結果の表: 1 行に、プログラム・モデル・effort の組 1 つの、点の付いた最後の回。行を押すと、その下に項目ごとの点・断られた理由・前の回を開く。
// 長くなったら、表の中だけをスクロールする（見出しの行は残す）
import { Fragment } from "react"
import { useMessages, useSettings } from "../../plugin-api/ui"
import { dateTimeText } from "../base"
import { markOf, NO_SCORE, pointsOf, scoreOf, verdictOf } from "./grade"
import { ITEM_RULES, TRIAL_ITEMS, type TrialItem } from "./items"
import { kit } from "./kit"
import styles from "./TrialVenue.module.css"
import type { TrialRun } from "./trial"
import type { ResultRow } from "./venue"
import { INTERRUPTION_WORDS, ITEM_WORDS, MARK_WORDS, VERDICT_WORDS } from "./words"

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
    <div className={styles.scroll}>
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
                  <td className={styles.score}>{score === NO_SCORE ? "—" : score}</td>
                  {TRIAL_ITEMS.map(item => (
                    <td key={item}>
                      <Mark run={run} item={item} />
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

function Mark({ run, item }: { run: TrialRun; item: TrialItem }) {
  const t = useMessages(kit)
  const mark = markOf(run, item)
  return (
    <span className={styles.mark} data-mark={mark} role="img" aria-label={t(MARK_WORDS[mark].name)}>
      {MARK_WORDS[mark].sign}
    </span>
  )
}

// 1 回の中身: 判定と、項目ごとの印・取れた点・満点（中断した回は印だけ）、つまずいた訳（催促と断り。断りの文は、AI に返した英語のまま）
function RunDetail({ run }: { run: TrialRun }) {
  const t = useMessages(kit)
  return (
    <>
      <p className={styles.verdict}>{t(VERDICT_WORDS[verdictOf(run)])}</p>
      {run.interrupted !== undefined && <p>{t(INTERRUPTION_WORDS[run.interrupted])}</p>}
      <ul className={styles.items}>
        {TRIAL_ITEMS.map(item => (
          <li key={item}>
            <Mark run={run} item={item} />
            <span>{t(ITEM_WORDS[item].long)}</span>
            {run.interrupted === undefined && (
              <span className={styles.points}>
                {t("{got} / {points} points", { got: pointsOf(run, item), points: ITEM_RULES[item].points })}
              </span>
            )}
            {run.progress[item]?.nudgedAt !== undefined && <p className={styles.stumble}>{t("It was nudged once")}</p>}
            {run.refusals[item]?.map((r, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 残した断りは並びが変わらず、同じ断りが 2 つあることもある
              <p key={i} className={styles.stumble}>
                {t("Refused: {operation}", { operation: r.operation })}
                <span>{r.detail ?? r.reason}</span>
              </p>
            ))}
          </li>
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
        {runs.map(run => {
          const score = scoreOf(run)
          return (
            <li key={run.startedAt}>
              <span>{dateTimeText(run.startedAt, lang)}</span>
              <span>
                {run.interrupted === undefined
                  ? t(VERDICT_WORDS[verdictOf(run)])
                  : t(INTERRUPTION_WORDS[run.interrupted])}
              </span>
              <span className={styles.points}>{score === NO_SCORE ? "—" : score}</span>
            </li>
          )
        })}
      </ul>
    </>
  )
}
