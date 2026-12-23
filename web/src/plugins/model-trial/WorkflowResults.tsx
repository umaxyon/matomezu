// ワークフローの試験の結果の表: 1 行に、モデルと文の組 1 つの、点の付いた最後の回。行を押すと、その下に場面と条件の結果・AI が書いた文・ほかの回を開く
import { Fragment } from "react"
import { useMessages, useSettings } from "../../plugin-api/ui"
import { dateTimeText, numberText } from "../base"
import { kit } from "./kit"
import venueStyles from "./TrialVenue.module.css"
import { scoreOfWorkflow, type WorkflowRun } from "./trial"
import styles from "./WorkflowTrial.module.css"
import { CONDITION_WORDS, INTERRUPTION_WORDS, SCENE_MARK_WORDS, SCENE_WORDS } from "./words"
import { type Condition, conditionResultOf, sceneMarkOf, TRIED_SCENES, type TriedScene } from "./workflow-part"
import type { WorkflowRow } from "./workflow-rows"

// どの行も開いていないときの値
export const NONE_OPEN: unique symbol = Symbol("none open")

export function WorkflowResults({
  rows,
  now,
  open,
  onOpen,
}: {
  rows: readonly WorkflowRow[]
  now: string // 今の文を見分ける値
  open: string | typeof NONE_OPEN // 開いている行の結果の id
  onOpen: (result: string | typeof NONE_OPEN) => void
}) {
  const t = useMessages(kit)
  return (
    <div className={venueStyles.scroll}>
      <table className={venueStyles.table}>
        <thead>
          <tr>
            <th scope="col">{t("Model")}</th>
            <th scope="col">{t("Score")}</th>
            {TRIED_SCENES.map(scene => (
              <th key={scene} scope="col">
                {t(SCENE_WORDS[scene].short)}
              </th>
            ))}
            <th scope="col">{t("Conditions")}</th>
            <th scope="col">{t("Text")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ result, run, score, present }) => {
            const opened = open === result.id
            const met = run.conditions.filter(c => conditionResultOf(run, c).met).length
            return (
              <Fragment key={result.id}>
                <tr
                  className={venueStyles.result}
                  data-present={present}
                  onClick={() => onOpen(opened ? NONE_OPEN : result.id)}
                >
                  <th scope="row">
                    <button type="button" className={venueStyles.model} aria-expanded={opened}>
                      {result.model}
                    </button>
                    {present && <span className={venueStyles.present}>{t("In a workroom now")}</span>}
                    <span className={venueStyles.program}>
                      {[result.program, ...(result.effort === undefined ? [] : [result.effort])].join(" / ")}
                    </span>
                  </th>
                  <td className={venueStyles.score}>{score ?? "—"}</td>
                  {TRIED_SCENES.map(scene => (
                    <td key={scene}>
                      <Mark run={run} scene={scene} />
                    </td>
                  ))}
                  <td>{run.conditions.length === 0 ? "—" : `${met} / ${run.conditions.length}`}</td>
                  <td>{result.text === now ? t("Same as now") : t("Before a change")}</td>
                </tr>
                {opened && (
                  <tr>
                    <td colSpan={TRIED_SCENES.length + 4} className={venueStyles.detail}>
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

// 場面の印（中断した回は、どの場面も確かめ切れていないので「—」）
function Mark({ run, scene }: { run: WorkflowRun; scene: TriedScene }) {
  const t = useMessages(kit)
  const mark = run.interrupted === undefined ? sceneMarkOf(run, scene) : "excluded"
  return (
    <span
      className={venueStyles.mark}
      data-mark={mark === "excluded" ? "unreached" : mark}
      role="img"
      aria-label={t(SCENE_MARK_WORDS[mark].name)}
    >
      {SCENE_MARK_WORDS[mark].sign}
    </span>
  )
}

// 1 回の中身: 場面ごとの印、条件ごとの結果、AI が書いた文（そのまま）
function RunDetail({ run }: { run: WorkflowRun }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const { asked, finished, nudges } = run.steps
  const texts = [
    { title: t("What it asked"), text: asked?.question },
    { title: t("What it made"), text: finished?.notice },
    { title: t("Its report"), text: finished?.report },
  ]
  return (
    <>
      <p>
        {dateTimeText(run.startedAt, lang)}
        {run.interrupted !== undefined && ` ${t(INTERRUPTION_WORDS[run.interrupted])}`}
      </p>
      {run.interrupted === undefined && (
        <ul className={venueStyles.items}>
          {TRIED_SCENES.map(scene => (
            <li key={scene}>
              <Mark run={run} scene={scene} />
              <span>{t(SCENE_WORDS[scene].short)}</span>
              <span className={venueStyles.points}>{t(SCENE_WORDS[scene].long)}</span>
            </li>
          ))}
          {run.conditions.map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 残した条件は並びが変わらず、同じ条件が 2 つあることもある
            <ConditionRow key={i} run={run} condition={c} />
          ))}
        </ul>
      )}
      {nudges.length > 0 && <p>{t("It was asked to go on: {count}", { count: numberText(nudges.length, lang) })}</p>}
      <dl className={styles.texts}>
        {texts.map(({ title, text }) => (
          <Fragment key={title}>
            <dt>{title}</dt>
            <dd>{text || t("None")}</dd>
          </Fragment>
        ))}
      </dl>
      <p className={venueStyles.limits}>{t("One run. How well the text is worded is not scored.")}</p>
    </>
  )
}

function ConditionRow({ run, condition }: { run: WorkflowRun; condition: Condition }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const { met, count } = conditionResultOf(run, condition)
  const mark = met ? "passed" : "failed"
  const found = (condition.kind === "includes") === met // 言葉が報告に在ったか
  return (
    <li>
      <span className={venueStyles.mark} data-mark={mark} role="img" aria-label={t(SCENE_MARK_WORDS[mark].name)}>
        {SCENE_MARK_WORDS[mark].sign}
      </span>
      <span>
        {t(CONDITION_WORDS[condition.kind], {
          value: condition.kind === "within" ? numberText(condition.count, lang) : `“${condition.words}”`,
        })}
      </span>
      <span className={venueStyles.points}>
        {count === 0
          ? t("There was no report")
          : condition.kind === "within"
            ? t("{count} characters", { count: numberText(count, lang) })
            : t(found ? "It was there" : "It was not there")}
      </span>
    </li>
  )
}

function EarlierRuns({ runs }: { runs: readonly WorkflowRun[] }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  if (runs.length === 0) return null
  return (
    <>
      <p className={venueStyles.verdict}>{t("Other runs")}</p>
      <ul className={venueStyles.items}>
        {runs.map(run => (
          <li key={run.startedAt}>
            <span>{dateTimeText(run.startedAt, lang)}</span>
            {run.interrupted !== undefined && <span>{t(INTERRUPTION_WORDS[run.interrupted])}</span>}
            <span className={venueStyles.points}>{scoreOfWorkflow(run) ?? "—"}</span>
          </li>
        ))}
      </ul>
    </>
  )
}
