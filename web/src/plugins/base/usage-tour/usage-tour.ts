// 使い方のツアー: matomezu に入っている、利用者に画面の使い方を教えるツアー。base が列挙 usage-tour を宣言し、案内する物を描くプラグインが値を足す。
// 値は、スポットの並び（spots: 文 text は足したプラグインの文言の鍵で、Markdown、landmark は指すランドマーク、view は見せる前に窓に出す画面、
// image は文の下に出す絵（明暗の 2 枚の URL と、代わりの文の文言の鍵）。open が OPEN_WORKER_BOOK なら、AI のいる最初のワークルームのワーカーブックを開いて見せる）。題は値の title。
// 利用者は使い方のツアーのダイアログから選んで、どこからでも始める（案内する画面は、スポットの view で窓に出す）
import { z } from "zod"
import { kit } from "../kit"
import { LANDMARK } from "../landmark/landmark"
import { MAX_SPOTS } from "../tour-run/spot"
import { enumRef } from "../utils/enum-ref"

// スポットで、AI のいる最初のワークルームのワーカーブック（ページの在る物）を開いて見せる。開けなければ、ブックスクリーンを出して文を添える
export const OPEN_WORKER_BOOK = "worker-book"

const TEXT = z.string().min(1)
const IMAGE = z.strictObject({ light: z.string().min(1), dark: z.string().min(1), alt: TEXT })
const PLACE_SPOT = z.strictObject({
  text: TEXT,
  landmark: enumRef(LANDMARK.id).optional(),
  view: z.string().min(1).optional(),
  image: IMAGE.optional(),
})
const WORKER_BOOK_SPOT = z.strictObject({ text: TEXT, open: z.literal(OPEN_WORKER_BOOK) })
const USAGE_SPOT = z.union([PLACE_SPOT, WORKER_BOOK_SPOT])
export type UsageSpot = z.output<typeof USAGE_SPOT>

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
