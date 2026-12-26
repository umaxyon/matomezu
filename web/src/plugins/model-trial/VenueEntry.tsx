// 試験会場の入り口: ヘルプセンターの行。
// 試験済みのモデルなら「確認済み✅」と点を添える。窓の中だけの書き込みの間とビジターの窓には出さない
import { useActions, useMessages, useRecords } from "../../plugin-api/ui"
import { ActionButton, UsageTourRow, useWindowOnlyWrites, useWorkroomRows } from "../base/ui"
import { scoreOf } from "./grade"
import { kit } from "./kit"
import { RESULT } from "./results"
import { TRIAL } from "./trial"
import { candidatesOf, chosenOf, isResultOf, NOBODY } from "./venue"
import { TRIAL_VENUE_DIALOG } from "./venue-dialog"

// 試験会場が初めに選ぶ AI の、点の付いた結果の文（無ければ空の文）
function useCheckedText(): string {
  const t = useMessages(kit)
  const candidates = candidatesOf(useWorkroomRows())
  const trials = useRecords(TRIAL.id, { where: [] })
  const results = useRecords(RESULT.id, { where: [] })
  const chosen = chosenOf(candidates, trials, undefined)
  const run = chosen === NOBODY ? undefined : results.find(r => isResultOf(r, chosen))?.runs[0]
  return run ? t("Checked ✅ {score} points", { score: scoreOf(run) }) : ""
}

export function VenueTourRow() {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const checked = useCheckedText()
  if (useWindowOnlyWrites()) return null
  return (
    <UsageTourRow title={t("Model trial")} note={checked}>
      <ActionButton onClick={() => openDialog(TRIAL_VENUE_DIALOG.id)}>{t("Trial venue")}</ActionButton>
    </UsageTourRow>
  )
}
