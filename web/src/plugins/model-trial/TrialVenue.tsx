// 試験会場のダイアログ: 上に選んでいる AI の鳥・名前・モデルと試験の趣旨、真ん中にこれまでの結果の表、一番下に開始の確認（試験中は、進みと［試験をやめる］）。
// 試験は、このダイアログを閉じても、始めた窓が続ける。終わったら、その AI の行を開く
import { useEffect, useRef, useState } from "react"
import { type DialogProps, useActions, useMessages, useRecords } from "../../plugin-api/ui"
import { Dialog, useWorkroomRows } from "../base/ui"
import { kit } from "./kit"
import { NONE_OPEN, ResultTable } from "./ResultTable"
import { ChosenAi, Footer, RunningFooter, StartFooter } from "./TrialParts"
import styles from "./TrialVenue.module.css"
import { RESULT, TRIAL } from "./trial"
import { candidatesOf, chosenOf, isResultOfTrial, NOBODY, resultRowsOf } from "./venue"
import type { TrialVenueArgs } from "./venue-dialog"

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
    const result = ended.workflow ? undefined : results.find(r => isResultOfTrial(r, ended))
    if (result === undefined) return
    seen.current = undefined
    setOpen(result.id)
  }, [trial, trials, results])
  const close = () => {
    if (args.welcome && args.participant !== undefined)
      openDialog("@matomezu/base:participant-welcome", { participant: args.participant })
    else onClose()
  }
  const rows = resultRowsOf(results, candidates, chosen)
  return (
    <Dialog title={t("Trial venue")} width={720} onClose={close}>
      {chosen !== NOBODY && (
        <ChosenAi chosen={chosen} candidates={candidates} fixed={trial !== undefined} onPick={setPicked} />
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
        <RunningFooter key={trial.id} trial={trial} onClose={close} />
      ) : (
        <StartFooter
          key={chosen.participant}
          chosen={chosen}
          text={t(
            "It takes about 1 to 3 minutes, longer if the AI gets stuck, and uses the usage limit of this AI. The screen answers questions and gives the OK in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.",
          )}
          projectName={t("Model trial")}
          ticketName={t("Add up the numbers (model trial)")}
          onClose={close}
        />
      )}
    </Dialog>
  )
}
