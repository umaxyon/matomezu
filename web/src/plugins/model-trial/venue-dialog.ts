// 試験会場のダイアログと、そこから開く、試験の許しの確かめのダイアログの定義
import { kit } from "./kit"

export const TRIAL_VENUE_DIALOG = kit.defineDialog({ id: "trial-venue", title: "Trial venue" })

// 試験の許しの確かめ: pairedHost はペアリングしたホストのレコードの id
export interface TrialAllowArgs {
  readonly pairedHost: string
}
export const TRIAL_ALLOW_DIALOG = kit.defineDialogWith<TrialAllowArgs>()({
  id: "allow-trials",
  title: "Trials allowed from a host",
})
