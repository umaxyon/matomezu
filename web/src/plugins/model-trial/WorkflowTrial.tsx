// ワークフローの試験: ワークフローの画面の見出しの行のボタン［この文を試す］と、そのダイアログ。
// ダイアログは、上に試す AI、真ん中に試す場面と合格の条件、その下にこのプロジェクトのこれまでの結果、一番下に開始の確認を並べる
import { useEffect, useId, useRef, useState } from "react"
import {
  type DialogProps,
  useActions,
  useMessages,
  useRecord,
  useRecords,
  useUnfinishedText,
} from "../../plugin-api/ui"
import {
  ActionButton,
  controlClass,
  Dialog,
  IconButton,
  LineIcon,
  NumberInput,
  TextAround,
  TextField,
  useWindowOnlyWrites,
  useWorkroomRows,
} from "../base/ui"
import { kit } from "./kit"
import { ChosenAi, Footer, RunningFooter, StartFooter, UnscoredTrials } from "./TrialParts"
import venueStyles from "./TrialVenue.module.css"
import { PROJECT, TRIAL, WORKFLOW_RESULT } from "./trial"
import { candidatesOf, chosenOf, NOBODY, resultWithRunOf } from "./venue"
import { NONE_OPEN, WorkflowResults } from "./WorkflowResults"
import styles from "./WorkflowTrial.module.css"
import { CONDITION_WORDS, SCENE_WORDS } from "./words"
import { WORKFLOW_TRIAL_DIALOG, type WorkflowTrialArgs } from "./workflow-dialog"
import {
  CONDITIONS_MAX,
  COUNT_MAX,
  type Condition,
  draftOf,
  draftText,
  TRIED_SCENES,
  triedIn,
  WORDS_MAX,
} from "./workflow-part"
import { isResultOfWorkflowTrial, lastConditionsOf, workflowRowsOf } from "./workflow-rows"

export function WorkflowTrialButton({
  project,
  disabled,
  leave,
}: {
  project: string
  disabled: boolean
  leave: (go: () => void) => void
}) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  if (useWindowOnlyWrites()) return null
  return (
    <ActionButton disabled={disabled} onClick={() => leave(() => openDialog(WORKFLOW_TRIAL_DIALOG.id, { project }))}>
      {t("Try this text")}
    </ActionButton>
  )
}

export function WorkflowTrialDialog({ args: { project }, onClose }: DialogProps<WorkflowTrialArgs>) {
  const t = useMessages(kit)
  const candidates = candidatesOf(useWorkroomRows())
  const trials = useRecords(TRIAL.id, { where: [] })
  const results = useRecords(WORKFLOW_RESULT.id, { where: [{ key: "project", eq: project }] })
  const tried = triedIn(useRecord("@matomezu/workflow:workflow", project))
  const [picked, setPicked] = useState<string>()
  const [open, setOpen] = useState<string | typeof NONE_OPEN>(NONE_OPEN)
  // 触るまでは、このプロジェクトで最後に試したときの条件。書きかけは置き場にも預ける（窓を読み直しても戻る）
  const last = lastConditionsOf(results)
  const [draft, setDraft] = useUnfinishedText(
    kit,
    { on: { record: { kind: PROJECT, id: project } }, form: "conditions" },
    draftText(last),
  )
  const chosen = chosenOf(candidates, trials, picked)
  const trial = chosen === NOBODY ? undefined : trials.find(x => x.participant === chosen.participant)
  // 選んでいる AI が、ほかのプロジェクトの文を試していることもある
  const here = trial?.workflow?.project === project ? trial.workflow : undefined
  const conditions = here?.conditions ?? draftOf(draft) ?? last
  // 見ている間に試験が終わったら、その結果の行を開く
  const seen = useRef(trial)
  useEffect(() => {
    if (trial) {
      seen.current = trial
      setPicked(trial.participant)
      return
    }
    const ended = seen.current
    if (ended === undefined || trials.some(x => x.id === ended.id)) return
    seen.current = undefined
    const result = resultWithRunOf(results, ended, isResultOfWorkflowTrial)
    if (result) setOpen(result.id)
  }, [trial, trials, results])
  const blank = conditions.some(c => c.kind !== "within" && c.words.trim() === "")
  const missing = blank
    ? t("Write the words of each condition, or remove it.")
    : tried.scenes.length + conditions.length === 0
      ? t("Every step to try is off. Add a condition, or turn a step on.")
      : ""
  const rows = workflowRowsOf(results, candidates, chosen)
  return (
    <Dialog title={t("Workflow trial")} width={720} onClose={onClose}>
      {chosen !== NOBODY && (
        <ChosenAi chosen={chosen} candidates={candidates} fixed={trial !== undefined} onPick={setPicked} />
      )}
      <p className={venueStyles.about}>
        {t(
          "The text of this project is copied to a project for the trial, and the AI is given one small task there. It is asked not to touch files.",
        )}
      </p>
      <div className={styles.columns}>
        <section>
          <b>{t("Steps to try (set by matomezu)")}</b>
          <ul className={styles.list}>
            {TRIED_SCENES.map(scene => {
              const on = tried.scenes.includes(scene)
              return (
                <li key={scene} data-off={!on}>
                  <span aria-hidden>{on ? "☑" : "—"}</span>
                  <span>{t(SCENE_WORDS[scene].short)}</span>
                  <small>{on ? t(SCENE_WORDS[scene].long) : t("Off, so not tried")}</small>
                </li>
              )
            })}
          </ul>
          <small>{t("Delivery and the steps that are off are not tried")}</small>
        </section>
        <section>
          <b>{t("What the text you wrote must achieve")}</b>
          <Conditions
            conditions={conditions}
            fixed={trial !== undefined}
            onChange={next => setDraft(draftText(next))}
          />
          <small>{t("Without conditions, only the steps are scored")}</small>
        </section>
      </div>
      <p className={venueStyles.heading}>
        <b>{t("Results so far in this project")}</b>
      </p>
      {rows.length === 0 ? (
        <p className={venueStyles.nothing}>{t("This project's text has not been tried yet")}</p>
      ) : (
        <WorkflowResults rows={rows} now={tried.text} open={open} onOpen={setOpen} />
      )}
      <UnscoredTrials project={project} />
      {chosen === NOBODY ? (
        <Footer
          title={t("No AI is in a workroom")}
          text={t("Have an AI join a workroom, then come back here.")}
          onClose={onClose}
        />
      ) : trial ? (
        <RunningFooter key={trial.id} trial={trial} onClose={onClose} />
      ) : (
        <StartFooter
          key={chosen.participant}
          chosen={chosen}
          text={t(
            "It takes a few minutes and uses the usage limit of this AI. The screen answers in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.",
          )}
          projectName={t("Workflow trial")}
          ticketName={t("Write a notice (workflow trial)")}
          workflow={{ project, ...tried, conditions: [...conditions] }}
          missing={missing}
          onClose={onClose}
        />
      )}
    </Dialog>
  )
}

const NEW_CONDITIONS: Readonly<Record<Condition["kind"], Condition>> = {
  within: { kind: "within", count: 200 },
  includes: { kind: "includes", words: "" },
  excludes: { kind: "excludes", words: "" },
}
const KINDS = ["within", "includes", "excludes"] as const

// 合格の条件の並び: 行ごとに値を直すか消し、下の選択で足す
function Conditions({
  conditions,
  fixed,
  onChange,
}: {
  conditions: readonly Condition[]
  fixed: boolean
  onChange: (conditions: readonly Condition[]) => void
}) {
  const t = useMessages(kit)
  const id = useId()
  const put = (at: number, next: Condition) => onChange(conditions.map((c, i) => (i === at ? next : c)))
  return (
    <>
      <ul className={styles.list}>
        {conditions.map((c, i) => {
          const name = t(CONDITION_WORDS[c.kind], { value: "…" })
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: 条件に id は無く、同じ条件が 2 つあることもある
            <li key={`${id}${conditions.length}-${i}`}>
              <TextAround text={t(CONDITION_WORDS[c.kind], { value: "{value}" })} part="value">
                {c.kind === "within" ? (
                  <NumberInput
                    label={name}
                    value={c.count}
                    min={1}
                    max={COUNT_MAX}
                    disabled={fixed}
                    accepts={n => Number.isInteger(n) && n >= 1 && n <= COUNT_MAX}
                    onTyped={count => put(i, { ...c, count })}
                  />
                ) : (
                  <TextField
                    className={controlClass}
                    aria-label={name}
                    value={c.words}
                    maxLength={WORDS_MAX}
                    disabled={fixed}
                    onChange={e => put(i, { ...c, words: e.target.value })}
                  />
                )}
              </TextAround>
              <IconButton
                label={t("Remove the condition")}
                disabled={fixed}
                onClick={() => onChange(conditions.filter((_, at) => at !== i))}
              >
                <LineIcon size={14}>
                  <path d="M6 6l12 12M18 6L6 18" />
                </LineIcon>
              </IconButton>
            </li>
          )
        })}
      </ul>
      {!fixed && conditions.length < CONDITIONS_MAX && (
        <select
          className={controlClass}
          aria-label={t("Add a condition")}
          value=""
          onChange={e => {
            const kind = KINDS.find(k => k === e.target.value)
            if (kind) onChange([...conditions, NEW_CONDITIONS[kind]])
          }}
        >
          <option value="">{t("＋ Condition")}</option>
          {KINDS.map(kind => (
            <option key={kind} value={kind}>
              {t(CONDITION_WORDS[kind], { value: "…" })}
            </option>
          ))}
        </select>
      )}
    </>
  )
}
