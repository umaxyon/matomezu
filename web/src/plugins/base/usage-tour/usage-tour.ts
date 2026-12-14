// 使い方のツアー: matomezu に入っている、利用者に画面の使い方を教えるツアー。base が列挙 usage-tour を宣言し、案内する物を描くプラグインが値を足す。
// 値は、スポットの並び（spots: 文 text は足したプラグインの文言の鍵で、Markdown、landmark は指すランドマーク、view は見せる前に窓に出す画面）。題は値の title。
// 利用者は使い方のツアーのダイアログから選んで、どこからでも始める（案内する画面は、スポットの view で窓に出す）
import { z } from "zod"
import { kit } from "../kit"
import { LANDMARK } from "../landmark/landmark"
import { MAX_SPOTS } from "../tour-run/spot"
import { enumRef } from "../utils/enum-ref"

const USAGE_SPOT = z.strictObject({
  text: z.string().min(1),
  landmark: enumRef(LANDMARK.id).optional(),
  view: z.string().min(1).optional(),
})

export const USAGE_TOUR = kit.defineEnum({
  id: "usage-tour",
  title: "Usage tour",
  aiDescription:
    "The tours built into matomezu that teach the user how to use its screens. The user starts one from the usage tours dialog, anywhere: its spots show the screens they guide.",
  value: z.strictObject({ spots: z.array(USAGE_SPOT).min(1).max(MAX_SPOTS) }),
})
export type UsageTourData = z.output<typeof USAGE_TOUR.value>

// 使い方のツアーのダイアログ（入っているツアーを並べ、選んで始める）
export const USAGE_TOURS_DIALOG = kit.defineDialog({ id: "usage-tours", title: "Usage tours" })

// 使い方のツアーのダイアログを開く（ようこそのダイアログ・ウェルカムステッパー・利用者パネルの ? が呼ぶ）
export const USAGE_TOURS_OPEN = kit.defineScreenCommand({
  id: "usage-tours-open",
  title: "Usage tours",
  run: (_ctx, a) => a.openDialog(USAGE_TOURS_DIALOG.id),
  when: () => true,
})
