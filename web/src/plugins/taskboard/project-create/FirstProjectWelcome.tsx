// 参加を受け入れたときのダイアログ（base のスロット participant-welcome-extras）に置く「matomezu へようこそ」: プロジェクトが 1 つも無い（閉じた物も数え、試験用プロジェクトは数えない）間だけ出す、
// 最初のプロジェクトを作るプロジェクト作成ステッパー（段はスロット first-project-steps）。作ったあとは、同じダイアログの間は出し続ける。
// 出している間はダイアログの題と［閉じる］を、完了の段の前は主ボタンも受け持つ。完了の段まで閉じさせない（作れない・断られたときだけ、作成の段に［閉じる］を出す）。プロジェクトを作れない窓には出さない
import { useEffect, useState } from "react"
import { PROBE_ARG, useAllowedOn, useCommand, useMessages, useRecords } from "../../../plugin-api/ui"
import { ActionButton, useStartTourValue } from "../../base/ui"
import { kit } from "../kit"
import { isTrialProject, PROJECT } from "../project"
import { PROJECT_ADD } from "../project/actions"
import { TUTORIAL } from "../tutorial"
import { FIRST_PROJECT_STEPS } from "."
import { ProjectStepper, type ProjectStepperAt } from "./ProjectStepper"

export function FirstProjectWelcome({
  participant,
  takePrimary,
  takeDialog,
}: {
  participant: string
  takePrimary: () => () => void
  takeDialog: (title: string) => () => void
}) {
  const t = useMessages(kit)
  const projects = useRecords(PROJECT.id, { where: [] })
  const making = useAllowedOn(PROJECT_ADD.id, { name: PROBE_ARG })
  const [at, setAt] = useState<ProjectStepperAt>("make")
  const shown = !(!making.ok && making.hidden) && (at !== "make" || projects.every(isTrialProject))
  const startTour = useStartTourValue()
  const close = useCommand("@matomezu/base:dialog-close")
  const title = t("Welcome to matomezu")
  useEffect(() => (shown ? takeDialog(title) : undefined), [shown, takeDialog, title])
  useEffect(() => (shown && at !== "done" ? takePrimary() : undefined), [shown, at, takePrimary])
  if (!shown) return null
  return (
    <ProjectStepper
      steps={FIRST_PROJECT_STEPS}
      stepProps={{ participant }}
      onAt={setAt}
      make={{
        title: t("Make the first project to manage your tasks"),
        hold: create => making.ok && !create.refused,
        buttons: create =>
          making.ok && !create.refused ? null : <ActionButton onClick={() => close.run()}>{t("Close")}</ActionButton>,
      }}
      doneButtons={
        <>
          <ActionButton
            onClick={() => {
              close.run()
              startTour(TUTORIAL.id)
            }}
          >
            {t("Start the tutorial")}
          </ActionButton>
          <ActionButton primary onClick={() => close.run()}>
            {t("Close")}
          </ActionButton>
        </>
      }
    />
  )
}
