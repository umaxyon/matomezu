// 使い方のツアー: matomezu に入っている、利用者に画面の使い方を教えるツアー。base が列挙 usage-tour を宣言し、案内する物を描くプラグインが値を足す。
// 値は、スポットの並び（spots: 文 text は足したプラグインの文言の鍵で、Markdown、landmark は指すランドマーク、view は見せる前に窓に出す画面、
// picture は文の横（pictureBelow なら文の下）に出す絵（列挙 tour-picture の値の id）、madeBook は見せる前にツアーのスクリーンに開く、ツアー用データのブック、madeScreen は見せる前にツアーのスクリーンとして開く、ツアー用データを見せるスクリーン）。題は値の title。
// 利用者は使い方のツアーのダイアログから選んで、どこからでも始める（案内する画面は、スポットの view で窓に出す）。
// 見せる物を持たない利用者のために、値はツアー用データ（tourData）を名指せる: ツアーを始めるとき、値を足したプラグインのアクション（利用者だけが行い、コマンドに結ばない物）が、
// 窓の中だけの書き込みで郵便・プロジェクト・ブックなどを作り、終えると消える。
// スポットの並びの代わりに、ツアーの場面の並び（scenes）を持つツアーは、ツアー用データの上で、本物の画面の決まった所だけを利用者に押させて進む
import { z } from "zod"
import type { CatalogCheckDef } from "../../../core/core-catalog"
import { enumValuesOf } from "../../../core/enum"
import { problem } from "../../../core/errors"
import { splitId } from "../../../core/names"
import { kit } from "../kit"
import { LANDMARK } from "../landmark/landmark"
import { MAX_SCENES } from "../tour-run/scenes"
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
  pictureBelow: z.literal(true).optional(), // 絵 picture を文の右でなく下に出し、吹き出しを広げない（小さな絵に書く）
  // ツアー用データを作るアクション（ツアーの tourData のどれか）の id。ツアー用データを作ったら、そのアクションが返した物（MadeBookSchema の形）のブックを、
  // ツアーのスクリーンに開いてから見せる（絵 picture は出さない）。作らなかったツアー（ビジターの窓など）では開かず、picture があれば絵を出す
  madeBook: TEXT.optional(),
  // ブック madeBook を作らなかったツアーで、landmark と view の代わりに指す物（picture も無いときに書く）
  withoutBook: z.strictObject({ landmark: enumRef(LANDMARK.id), view: TEXT.optional() }).optional(),
  // madeBook と同じく、アクションが返した物（MadeScreenSchema の形）のスクリーンを、ツアーのスクリーンとして開いてから見せる。madeBook とは一緒に書けない
  madeScreen: TEXT.optional(),
})
const USAGE_SPOT = USAGE_SPOT_FIELDS.refine(s => s.madeBook === undefined || s.madeScreen === undefined, {
  path: ["madeScreen"],
  message: "madeBook and madeScreen cannot both be written",
})
  .refine(s => s.withoutBook === undefined || (s.madeBook !== undefined && s.picture === undefined), {
    path: ["withoutBook"],
    message: "withoutBook needs madeBook, and cannot be written with picture",
  })
  .refine(s => s.pictureBelow === undefined || s.picture !== undefined, {
    path: ["pictureBelow"],
    message: "pictureBelow needs picture",
  })
export type UsageSpot = z.output<typeof USAGE_SPOT>

// ツアーの場面 1 つ: 中央の説明（題 title・文 text・絵 picture）→ 利用者が押す（presses）→ 結果 result。文はどれも、足したプラグインの文言の鍵。
// step は窓の右下の一覧に出す短い名前、view は押す所を見せる前に窓に出す画面。
// presses は、あとに書いた物の landmarks のどれかが見えていれば、そちらを押させる（並びは押す順の番号ではない）。
// ends は、利用者が行うとツアーの場面が終わるアクション（どれか 1 つ）、after は、ツアーの場面が終わったあとに base が行う、ツアー用データを作るアクション（tourData と同じ決まり）
const PICTURE = enumRef(TOUR_PICTURE.id).optional()
const VIEW = TEXT.optional()
const LANDMARK_NAME = enumRef(LANDMARK.id)
const USAGE_SCENE = z.strictObject({
  step: TEXT,
  title: TEXT,
  text: TEXT,
  picture: PICTURE,
  view: VIEW,
  presses: z.array(z.strictObject({ landmarks: z.array(LANDMARK_NAME).min(1), text: TEXT })).min(1),
  ends: z.array(TEXT).min(1),
  after: z.array(TEXT).min(1).optional(),
  result: z.strictObject({ title: TEXT, text: TEXT, landmark: LANDMARK_NAME.optional(), view: VIEW }),
})
export type UsageScene = z.output<typeof USAGE_SCENE>

// ツアー用データを作るアクションの id の並び（ツアーを始めるとき、並びの順に引数 TourDataArgs で行う）
const TOUR_DATA = z.array(TEXT).min(1)
// ツアー用データに、このツアーを名乗った作例（作例の usageTour）を使うか: true なら、名乗った作例が 1 つも無い組み立てでは、一覧に出さない（スポットのツアーが visitors で、ツアー用データを作らずに出せると名乗っていれば、そのように出す）
const NEEDS_EXAMPLES = z.literal(true).optional()

// 一覧での並びの番号（小さいほど上。書かなければ、番号のある物の後ろに、機能台帳に入った順で並ぶ）
const ORDER = z.number().int().min(1).optional()

// スポットの並びを見せるツアー
const SPOT_TOUR = z.strictObject({
  order: ORDER,
  spots: z.array(USAGE_SPOT).min(1).max(MAX_SPOTS),
  tourData: TOUR_DATA.optional(),
  // ビジターの窓での出し方: without-tour-data なら、ツアー用データを作らずに出す（要る作例の無い組み立てでも、同じように出す）。言わなければ、ツアー用データのあるツアーはビジターの窓の一覧に出さない
  visitors: z.literal(WITHOUT_TOUR_DATA).optional(),
  needsExamples: NEEDS_EXAMPLES,
})
// ツアーの場面の並び scenes を、ツアー用データの上で利用者に押させて見せるツアー（ビジターの窓には出さない）。ending は最後のツアーの場面のあとの説明
const SCENE_TOUR = z.strictObject({
  order: ORDER,
  scenes: z.array(USAGE_SCENE).min(1).max(MAX_SCENES),
  ending: z.strictObject({ title: TEXT, text: TEXT, picture: PICTURE }),
  tourData: TOUR_DATA,
  needsExamples: NEEDS_EXAMPLES,
})

export const USAGE_TOUR = kit.defineEnum({
  id: "usage-tour",
  title: "Usage tour",
  aiDescription:
    "The tours built into matomezu that teach the user how to use its screens. The user starts one from the usage tours dialog, anywhere: its spots show the screens they guide, or its scenes let the user press the real screens on data made only for the tour.",
  value: z.union([SPOT_TOUR, SCENE_TOUR]),
})
export type SpotTourData = z.output<typeof SPOT_TOUR>
export type SceneTourData = z.output<typeof SCENE_TOUR>
export type UsageTourData = z.output<typeof USAGE_TOUR.value>

// 使い方のツアーの値を、一覧に並べる順に返す
export const usageToursOf = (catalog: Parameters<typeof enumValuesOf>[0]) =>
  enumValuesOf(catalog, USAGE_TOUR.id)
    .map(v => ({ id: v.id, title: v.title, data: v.data as UsageTourData }))
    .sort((a, b) => (a.data.order ?? Number.MAX_SAFE_INTEGER) - (b.data.order ?? Number.MAX_SAFE_INTEGER))

// ツアーの場面の並びを見せるツアーか
export const isSceneTour = (data: UsageTourData): data is SceneTourData => "scenes" in data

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

// 郵便を届けるツアー用データのアクションが返す物のうち、届けた郵便の id
export const MadeMailSchema = z.object({ mail: z.string().min(1) })

// 使い方のツアーの決まり: ツアー用データのアクション（tourData とツアーの場面の after）は在り（E452）、利用者だけが、窓の中だけの書き込みの間だけ行う物で（userOnly と windowOnly。E453）、
// 書庫が対象なら readsPages: "meta" を書く（窓は全部のブックの中身を持たない。E456）。スポットの madeBook・madeScreen は、その値の tourData にある（E454）。
// ツアーの場面を持つツアーは、ツアーの場面が終わるアクション（ends）も在り（E452）、追加プラグインの値は自分のプラグインのアクションだけを名指し（E457）、
// ツアー用データのアクションを 2 度書かない（作った物はアクションの id で持つ。E458）
export const USAGE_TOUR_CHECK: CatalogCheckDef = catalog =>
  enumValuesOf(catalog, USAGE_TOUR.id).flatMap(v => {
    const data = v.data as UsageTourData
    const missing = (action: string, field: string) =>
      catalog.actions.has(action) ? [] : [problem("E452", { id: v.id, field, action })]
    const makes = (action: string, field: string) => {
      const def = catalog.actions.get(action)
      if (!def) return missing(action, field)
      return [
        ...(def.userOnly === true && def.windowOnly === true ? [] : [problem("E453", { id: v.id, field, action })]),
        ...(def.target !== "library" || def.readsPages === "meta"
          ? []
          : [problem("E456", { id: v.id, field, action })]),
      ]
    }
    const named = (data.tourData ?? []).map(action => ({ action, field: "tourData" }))
    if (!isSceneTour(data)) {
      const made = data.tourData ?? []
      const opened = data.spots.flatMap((s, i) =>
        [s.madeBook, s.madeScreen].flatMap(action =>
          action === undefined || made.includes(action) ? [] : [problem("E454", { id: v.id, spot: i + 1, action })],
        ),
      )
      return [...named.flatMap(n => makes(n.action, n.field)), ...opened]
    }
    const after = data.scenes.flatMap((s, i) =>
      (s.after ?? []).map(action => ({ action, field: `the after of scene ${i + 1}` })),
    )
    const ends = data.scenes.flatMap((s, i) => s.ends.map(action => ({ action, field: `the ends of scene ${i + 1}` })))
    const making = [...named, ...after]
    const ids = making.map(n => n.action)
    const twice = new Set(ids.filter((id, i) => ids.indexOf(id) !== i))
    return [
      ...making.flatMap(n => makes(n.action, n.field)),
      ...ends.flatMap(n => missing(n.action, n.field)),
      ...[...making, ...ends].flatMap(n => (mayName(v.id, n.action) ? [] : [problem("E457", { id: v.id, ...n })])),
      ...[...twice].map(action => problem("E458", { id: v.id, action })),
    ]
  })

// 値 tour を足したプラグインが、アクション action を名指せるか: 自分のプラグインの物か、どちらもビルトインプラグイン（id が @matomezu/ で始まる）の物
const mayName = (tour: string, action: string): boolean =>
  splitId(tour).owner === splitId(action).owner || (isBuiltinId(tour) && isBuiltinId(action))
const isBuiltinId = (id: string): boolean => id.startsWith("@matomezu/")

// 使い方のツアーのダイアログ（入っているツアーを並べ、選んで始める）
export const USAGE_TOURS_DIALOG = kit.defineDialog({ id: "usage-tours", title: "Usage tours" })

// 使い方のツアーの一覧の先頭に、ほかのプラグインが足す行を置くスロット（行は UsageTourRow で描く）。出すかは置いたウィジェットが決める
export const USAGE_TOUR_ROWS = kit.name("usage-tour-rows")

// 使い方のツアーのダイアログを開く（ようこそのダイアログ・ウェルカムステッパー・利用者パネルの ? が呼ぶ）
export const USAGE_TOURS_OPEN = kit.defineScreenCommand({
  id: "usage-tours-open",
  title: "Usage tours",
  run: (_ctx, a) => a.openDialog(USAGE_TOURS_DIALOG.id),
  when: () => true,
})
