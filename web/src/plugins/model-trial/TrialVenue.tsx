// 試験会場のダイアログ: 上に選んでいる AI の鳥・名前・モデルと試験の趣旨、真ん中にこれまでの結果の表、一番下に開始の確認（試験中は、進みと［試験をやめる］）。
// 試験は、このダイアログを閉じても、始めた窓が続ける。終わったら、その AI の行を開く
import { type ReactNode, useEffect, useRef, useState } from "react"
import { type DialogProps, useActions, useMessages, useRecords } from "../../plugin-api/ui"
import { modelText, NO_EFFORT } from "../base"
import {
  ActionButton,
  BirdWalk,
  controlClass,
  Dialog,
  EmojiText,
  Problem,
  useRefusalText,
  useWorkroomRows,
} from "../base/ui"
import { TRIAL_ITEMS } from "./items"
import { kit } from "./kit"
import { NONE_OPEN, ResultTable } from "./ResultTable"
import { useEndTrial, useStartTrial } from "./TrialRunner"
import styles from "./TrialVenue.module.css"
import { RESULT, TRIAL, type Trial } from "./trial"
import { type Candidate, candidatesOf, chosenOf, isResultOfTrial, NOBODY, readinessOf, resultRowsOf } from "./venue"
import type { TrialVenueArgs } from "./venue-dialog"
import { ITEM_WORDS } from "./words"

export function TrialVenueDialog({ args, onClose }: DialogProps<TrialVenueArgs>) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const candidates = candidatesOf(useWorkroomRows())
  const trials = useRecords(TRIAL.id, { where: [] })
  const results = useRecords(RESULT.id, { where: [] })
  const [picked, setPicked] = useState(args.participant)
  const [open, setOpen] = useState<string | typeof NONE_OPEN>(NONE_OPEN)
  const chosen = chosenOf(candidates, trials, picked)
  const trial = chosen === NOBODY ? undefined : trials.find(x => x.participant === chosen.participant)
  // 見ている間に試験が終わったら、その AI を選んだまま（ほかの AI の試験中でも）、その結果の行を開く
  const seen = useRef(trial)
  useEffect(() => {
    if (trial) {
      seen.current = trial
      setPicked(trial.participant)
      return
    }
    const ended = seen.current
    if (ended === undefined || trials.some(x => x.id === ended.id)) return
    const result = results.find(r => isResultOfTrial(r, ended))
    if (result === undefined) return
    seen.current = undefined
    setOpen(result.id)
  }, [trial, trials, results])
  // やめた試験の id。やめたのにまだ在れば、片付けが断られている
  const [stopped, setStopped] = useState("")
  const close = () => {
    if (args.welcome && args.participant !== undefined)
      openDialog("@matomezu/base:participant-welcome", { participant: args.participant })
    else onClose()
  }
  const rows = resultRowsOf(results, candidates, chosen)
  return (
    <Dialog title={t("Trial venue")} width={720} onClose={close}>
      {chosen !== NOBODY && (
        <div className={styles.sky}>
          <BirdWalk
            key={chosen.room.id}
            bird={chosen.room.bird}
            {...(chosen.room.palette ? { palette: chosen.room.palette } : {})}
            arrival="fly"
            awayLabel={chosen.room.name}
          >
            {style => <span className={styles.bird} style={style} aria-hidden />}
          </BirdWalk>
          <div className={styles.who}>
            {candidates.length > 1 && trial === undefined ? (
              <select
                className={controlClass}
                aria-label={t("The AI to try")}
                value={chosen.participant}
                onChange={e => setPicked(e.target.value)}
              >
                {candidates.map(c => (
                  <option key={c.participant} value={c.participant}>
                    {c.room.name}
                  </option>
                ))}
              </select>
            ) : (
              <b>
                <EmojiText text={chosen.room.name} />
              </b>
            )}
            <span>{modelText(chosen.model, chosen.effort)}</span>
          </div>
        </div>
      )}
      <p className={styles.about}>
        {t(
          "Find out, before you start, whether matomezu works with this AI. It tries 6 operations of matomezu and one small task, and gives a score out of 100.",
        )}
      </p>
      <p className={styles.heading}>
        <b>{t("Results so far")}</b>
        <span>{t("Every model tried on this matomezu, with its latest scored run")}</span>
      </p>
      {rows.length === 0 ? (
        <p className={styles.nothing}>{t("No model has been tried yet")}</p>
      ) : (
        <>
          <ResultTable rows={rows} open={open} onOpen={setOpen} />
          <p className={styles.hint}>{t("Press a row to see why it was refused, and its other runs")}</p>
        </>
      )}
      {chosen === NOBODY ? (
        <Footer
          title={t("No AI is in a workroom")}
          text={t("Have an AI join a workroom, then come back here.")}
          close={t("Close")}
          onClose={close}
        />
      ) : trial ? (
        <RunningFooter
          trial={trial}
          failed={stopped === trial.id}
          onStop={() => setStopped(trial.id)}
          onClose={close}
        />
      ) : (
        <StartFooter key={chosen.participant} chosen={chosen} onClose={close} />
      )}
    </Dialog>
  )
}

// 一番下の段: 見出しと説明、右に［閉じる］と、もう 1 つのボタン
function Footer({
  title,
  text,
  close,
  onClose,
  children,
}: {
  title: string
  text: string
  close: string
  onClose: () => void
  children?: ReactNode
}) {
  return (
    <div className={styles.footer}>
      <div className={styles.asking}>
        <b>{title}</b>
        <span>{text}</span>
      </div>
      <ActionButton onClick={onClose}>{close}</ActionButton>
      {children}
    </div>
  )
}

function StartFooter({ chosen, onClose }: { chosen: Candidate; onClose: () => void }) {
  const t = useMessages(kit)
  const start = useStartTrial()
  const refusalText = useRefusalText()
  const [problem, setProblem] = useState("")
  const readiness = readinessOf(chosen)
  if (readiness !== "ready")
    return (
      <Footer
        title={t("The trial cannot start now")}
        text={
          readiness === "working"
            ? t("This AI has work in progress. Start the trial when it has none.")
            : t("This AI still has work to hand over. Start the trial after that.")
        }
        close={t("Close")}
        onClose={onClose}
      />
    )
  const begin = () => {
    const done = start({
      workroom: chosen.room.id,
      start: {
        participant: chosen.participant,
        model: chosen.model,
        ...(chosen.effort === NO_EFFORT ? {} : { effort: chosen.effort }),
      },
      projectName: t("Model trial"),
      ticketName: t("Add up the numbers (model trial)"),
    })
    if (!done.ok) {
      const text = refusalText(done)
      setProblem(typeof text === "string" ? text : t("The trial could not start"))
    }
  }
  return (
    <>
      {problem !== "" && <Problem>{problem}</Problem>}
      <Footer
        title={t("Start the trial?")}
        text={t(
          "It takes about 1 to 3 minutes, longer if the AI gets stuck, and uses the usage limit of this AI. The screen answers questions and gives the OK in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.",
        )}
        close={t("Cancel")}
        onClose={onClose}
      >
        <ActionButton primary onClick={begin}>
          {t("Start")}
        </ActionButton>
      </Footer>
    </>
  )
}

function RunningFooter({
  trial,
  failed,
  onStop,
  onClose,
}: {
  trial: Trial
  failed: boolean
  onStop: () => void
  onClose: () => void
}) {
  const t = useMessages(kit)
  const { finish } = useEndTrial(trial)
  const stop = () => {
    finish("stopped")
    onStop()
  }
  const asked = TRIAL_ITEMS.filter(item => trial.progress[item] !== undefined)
  const now = asked.at(-1) ?? TRIAL_ITEMS[0]
  return (
    <>
      {failed && <Problem>{t("The trial could not stop. Try again in a moment.")}</Problem>}
      <Footer
        title={t("On trial ({at} / {all}): {item}", {
          at: Math.max(asked.length, 1),
          all: TRIAL_ITEMS.length,
          item: t(ITEM_WORDS[now].long),
        })}
        text={t("You can close this dialog and the trial goes on. Keep the window open.")}
        close={t("Close")}
        onClose={onClose}
      >
        <ActionButton danger onClick={stop}>
          {t("Stop the trial")}
        </ActionButton>
      </Footer>
    </>
  )
}
