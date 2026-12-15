// 使い方のツアー: matomezu に入っている、利用者に画面の使い方を教えるツアー。base が列挙 usage-tour を宣言し、案内する物を描くプラグインが値を足す。
// 値は、スポットの並び（spots: 文 text は足したプラグインの文言の鍵で、Markdown、landmark は指すランドマーク、view は見せる前に窓に出す画面、
// picture は文の横に出す絵（列挙 tour-picture の値の id）、madeBook は見せる前にツアーのスクリーンに開く、ツアー用データのブック、madeScreen は見せる前にツアーのスクリーンとして開く、ツアー用データを見せるスクリーン）。題は値の title。
// 利用者は使い方のツアーのダイアログから選んで、どこからでも始める（案内する画面は、スポットの view で窓に出す）。
// 見せる物を持たない利用者のために、値はツアー用データ（tourData）を名指せる: ツアーを始めるとき、値を足したプラグインのアクション（利用者だけが行い、コマンドに結ばない物）が、
// 窓の中だけの書き込みで郵便・プロジェクト・ブックなどを作り、終えると消える
import { z } from "zod"
import type { CatalogCheckDef } from "../../../core/core-catalog"
import { enumValuesOf } from "../../../core/enum"
import { problem } from "../../../core/errors"
import { kit } from "../kit"
import { LANDMARK } from "../landmark/landmark"
import { MAX_SPOTS } from "../tour-run/spot"
import { enumRef } from "../utils/enum-ref"

// ツアーの絵: 使い方のツアーのスポットが、文の横に出す絵の名前。絵を描くプラグインが値を足し、絵は見た目の側で結ぶ（ui の enumValueIcons）。
// 結んだ絵が無ければ、文だけを出す
export const TOUR_PICTURE = kit.defineEnum({
  id: "tour-picture",
  title: "Tour picture",
  aiDescription: "The pictures that the usage tours built into matomezu show under the text of a spot.",
  value: z.strictObject({}),
})

const TEXT = z.string().min(1)
// 値 visitors の、ビジターの窓ではツアー用データを作らずに出す
export const WITHOUT_TOUR_DATA = "without-tour-data"
const USAGE_SPOT_FIELDS = z.strictObject({
  text: TEXT,
  landmark: enumRef(LANDMARK.id).optional(),
  view: z.string().min(1).optional(),
  picture: enumRef(TOUR_PICTURE.id).optional(),
  // ツアー用データを作るアクション（ツアーの tourData のどれか）の id。ツアー用データを作ったら、そのアクションが返した物（MadeBookSchema の形）のブックを、
  // ツアーのスクリーンに開いてから見せる（絵 picture は出さない）。作らなかったツアー（ビジターの窓など）では開かず、picture があれば絵を出す
  madeBook: TEXT.optional(),
  // madeBook と同じく、アクションが返した物（MadeScreenSchema の形）のスクリーンを、ツアーのスクリーンとして開いてから見せる。madeBook とは一緒に書けない
  madeScreen: TEXT.optional(),
})
const USAGE_SPOT = USAGE_SPOT_FIELDS.refine(s => s.madeBook === undefined || s.madeScreen === undefined, {
  path: ["madeScreen"],
  message: "madeBook and madeScreen cannot both be written",
})
export type UsageSpot = z.output<typeof USAGE_SPOT>

export const USAGE_TOUR = kit.defineEnum({
  id: "usage-tour",
  title: "Usage tour",
  aiDescription:
    "The tours built into matomezu that teach the user how to use its screens. The user starts one from the usage tours dialog, anywhere: its spots show the screens they guide.",
  value: z.strictObject({
    spots: z.array(USAGE_SPOT).min(1).max(MAX_SPOTS),
    // ツアー用データを作るアクションの id の並び（ツアーを始めるとき、並びの順に引数 TourDataArgs で行う）
    tourData: z.array(TEXT).min(1).optional(),
    // ビジターの窓での出し方: without-tour-data なら、ツアー用データを作らずに出す（要る作例の無い組み立てでも、同じように出す）。言わなければ、ツアー用データのあるツアーはビジターの窓の一覧に出さない
    visitors: z.literal(WITHOUT_TOUR_DATA).optional(),
    // ツアー用データに、このツアーを名乗った作例（作例の usageTour）を使うか: true なら、名乗った作例が 1 つも無い組み立てでは、一覧に出さない（visitors で、ツアー用データを作らずに出せると名乗った物は出す）
    needsExamples: z.literal(true).optional(),
  }),
})
export type UsageTourData = z.output<typeof USAGE_TOUR.value>

// ツアー用データを作るアクションが受ける引数（base が決める形）: 始めるツアー tour（使い方のツアーの値の id。作る物の名前に、ツアーの題を使うときなど）
// made は、同じツアーで前に行ったツアー用データのアクションの id → そのアクションが返した物（行った順。省けば空）
export const TourDataArgsSchema = z.strictObject({
  tour: z.string().min(1),
  made: z.record(z.string(), z.unknown()).default({}),
})

// 前に作った物 made のうち、形 schema に合う一番あとの物（無ければ NOT_MADE）。作ったアクションのプラグインを名指さずに、前に作った物を受け取るのに使う
export const NOT_MADE: unique symbol = Symbol("not made")
export function lastMade<S extends z.ZodType>(
  made: z.output<typeof TourDataArgsSchema>["made"],
  schema: S,
): z.output<S> | typeof NOT_MADE {
  for (const value of Object.values(made).reverse()) {
    const read = schema.safeParse(value)
    if (read.success) return read.data
  }
  return NOT_MADE
}

// スポットの madeBook が名指すアクションが返す物のうち、開くブックと、そのページ（無ければ最初のページ）
export const MadeBookSchema = z.object({ book: z.string().min(1), page: z.string().min(1).optional() })

// スポットの madeScreen が名指すアクションが返す物のうち、開くスクリーンの定義の id と、開くときに渡す値
export const MadeScreenSchema = z.object({ screen: z.string().min(1), props: z.unknown() })

// 使い方のツアーの決まり: ツアー用データのアクションは在り（E452）、利用者だけが、窓の中だけの書き込みの間だけ行い（E453。AI に見せず、本物のデータに残さない）、書庫が対象なら readsPages: "meta" を書き（E456。窓はどのブックの中身も持つとは限らず、書かないとツアーを始められない）、スポットの madeBook・madeScreen は tourData のどれか（E454）
export const USAGE_TOUR_CHECK: CatalogCheckDef = catalog =>
  enumValuesOf(catalog, USAGE_TOUR.id).flatMap(v => {
    const data = v.data as UsageTourData
    const named = data.tourData ?? []
    const actions = named.flatMap(action => {
      const def = catalog.actions.get(action)
      if (!def) return [problem("E452", { id: v.id, action })]
      return [
        ...(def.userOnly === true && def.windowOnly === true ? [] : [problem("E453", { id: v.id, action })]),
        ...(def.target !== "library" || def.readsPages === "meta" ? [] : [problem("E456", { id: v.id, action })]),
      ]
    })
    const opened = data.spots.flatMap((s, i) =>
      [s.madeBook, s.madeScreen].flatMap(action =>
        action === undefined || named.includes(action) ? [] : [problem("E454", { id: v.id, spot: i + 1, action })],
      ),
    )
    return [...actions, ...opened]
  })

// 使い方のツアーのダイアログ（入っているツアーを並べ、選んで始める）
export const USAGE_TOURS_DIALOG = kit.defineDialog({ id: "usage-tours", title: "Usage tours" })

// 使い方のツアーのダイアログを開く（ようこそのダイアログ・ウェルカムステッパー・利用者パネルの ? が呼ぶ）
export const USAGE_TOURS_OPEN = kit.defineScreenCommand({
  id: "usage-tours-open",
  title: "Usage tours",
  run: (_ctx, a) => a.openDialog(USAGE_TOURS_DIALOG.id),
  when: () => true,
})
