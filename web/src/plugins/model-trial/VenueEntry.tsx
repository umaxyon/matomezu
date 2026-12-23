// 試験会場の入り口: ようこそのダイアログの参加者の下（VenueWelcome）と、使い方のツアーの一覧の行（VenueTourRow）。
// 試験済みのモデルなら「確認済み✅」と点を添える。窓の中だけの書き込みの間とビジターの窓には出さない
import { useRef } from "react"
import { useActions, useMessages, useRecords } from "../../plugin-api/ui"
import { ActionButton, UsageTourRow, useWindowOnlyWrites, useWorkroomRows } from "../base/ui"
import { NO_SCORE, scoreOf } from "./grade"
import { kit } from "./kit"
import styles from "./TrialVenue.module.css"
import { PROJECT, RESULT, shownRunOf, TRIAL } from "./trial"
import { candidatesOf, chosenOf, isResultOf, NOBODY } from "./venue"
import { TRIAL_VENUE_DIALOG } from "./venue-dialog"

// 試験会場が選ぶ AI（participant があれば、その参加者）の、点の付いた結果の文（無ければ空の文）
function useCheckedText(participant?: string): string {
  const t = useMessages(kit)
  const candidates = candidatesOf(useWorkroomRows())
  const trials = useRecords(TRIAL.id, { where: [] })
  const results = useRecords(RESULT.id, { where: [] })
  const chosen = chosenOf(candidates, trials, participant)
  const result = chosen === NOBODY ? undefined : results.find(r => isResultOf(r, chosen))
  const score = result ? scoreOf(shownRunOf(result)) : NO_SCORE
  return score === NO_SCORE ? "" : t("Checked ✅ {score} points", { score })
}

// 最初のプロジェクトを作るステッパーの途中で試験会場へ移ると、残りの段に戻れない。開いてからプロジェクト（試験用の物は除く）が増えたら出さない
function useProjectMade(): boolean {
  const count = useRecords(PROJECT, { where: [] }).filter(p => !p.trial).length
  const first = useRef(count)
  return count > first.current
}

export function VenueWelcome({ participant }: { participant: string }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const checked = useCheckedText(participant)
  const made = useProjectMade()
  if (useWindowOnlyWrites() || made) return null
  return (
    <div className={styles.entry}>
      <div>
        <b>{t("See if matomezu works with this AI")}</b>
        <span className={styles.program}>{checked || t("It gives a score out of 100")}</span>
      </div>
      <ActionButton onClick={() => openDialog(TRIAL_VENUE_DIALOG.id, { participant, welcome: true })}>
        {t("Trial venue")}
      </ActionButton>
    </div>
  )
}

export function VenueTourRow() {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const checked = useCheckedText()
  if (useWindowOnlyWrites()) return null
  return (
    <UsageTourRow title={t("Model trial")} note={checked}>
      <ActionButton onClick={() => openDialog(TRIAL_VENUE_DIALOG.id, {})}>{t("Trial venue")}</ActionButton>
    </UsageTourRow>
  )
}
