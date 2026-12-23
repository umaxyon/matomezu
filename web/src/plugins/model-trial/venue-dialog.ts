// 試験会場のダイアログの定義: 参加者を渡すと、その AI を選んで開く。welcome なら、閉じたときにようこそのダイアログへ戻る
import { kit } from "./kit"

export interface TrialVenueArgs {
  readonly participant?: string
  readonly welcome?: true
}

export const TRIAL_VENUE_DIALOG = kit.defineDialogWith<TrialVenueArgs>()({
  id: "trial-venue",
  title: "Trial venue",
})
