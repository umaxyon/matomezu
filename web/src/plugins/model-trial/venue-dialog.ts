// 試験会場のダイアログと、そこから開く、試験の許し（ペアリングしたホストの並び）のダイアログと、その確かめのダイアログの定義
import { kit } from "./kit"

export const TRIAL_VENUE_DIALOG = kit.defineDialog({ id: "trial-venue", title: "Trial venue" })

export const TRIAL_ALLOWS_DIALOG = kit.defineDialog({ id: "trial-allows", title: "Trials allowed from a host" })

// 試験の許しの確かめ: pairedHost はペアリングしたホストのレコードの id
export interface TrialAllowArgs {
  readonly pairedHost: string
}
export const TRIAL_ALLOW_DIALOG = kit.defineDialogWith<TrialAllowArgs>()({
  id: "allow-trials",
  title: "Change whether trials from a host are allowed",
})
