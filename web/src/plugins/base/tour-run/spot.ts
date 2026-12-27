// ツアースポット: ツアーの 1 つ分。吹き出しの文 text（Markdown）と、指す物（ブックの中の場所か、matomezu 外観枠の物のランドマークか、指さない）と、
// ランドマークか指さないスポットなら、見せる前に窓に出す画面 view（無ければ窓を替えない）。
// ツアーはスポットの並びで、前から順に見せる。指す物が今の画面に無ければ、吹き出しだけを窓の真ん中に出して続ける
import { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import { idRef } from "../../../core/id-ref"
import { LANDMARK } from "../landmark/landmark"
import { enumRef } from "../utils/enum-ref"

// 1 つのツアーのスポットの数の上限と、吹き出しの文の長さの上限
export const MAX_SPOTS = 20
const MAX_SPOT_TEXT = 300

const TEXT = z.string().trim().min(1).max(MAX_SPOT_TEXT)
// ツアーを左右 2 つのステージに分けて見せるときに、ブックの中の場所を開く側
const SIDE = z.enum(["left", "right"])
// ブックの中の場所を指す: ブック book と、そのページ page と、ページの物 ids（物はページを言うときだけ）と、開く側 side。
// どれかのスポットが side を言うツアーは、左右 2 つのステージに分けて見せる（side を言わないスポットは右。左は初め、始めたステージで開いていた物。tour-screen.tsx）
const BOOK_SPOT = z.strictObject({
  text: TEXT,
  book: idRef(z.string().min(1)),
  page: idRef(z.string().min(1)).optional(),
  ids: z.array(z.string().min(1)).min(1).optional(),
  side: SIDE.optional(),
})
export type TourSide = z.output<typeof SIDE>
// スポットを見せる前に窓に出す画面 view（スクリーンの定義の id か、スクリーンが中に描くと名乗った画面の id。tour-screen.tsx）。ブックの中の場所は、ツアーのスクリーンに開くので言わない
const VIEW = z.string().min(1).optional()
// matomezu 外観枠の物を、ランドマーク（列挙 landmark の値の id）で指す
const LANDMARK_NAME = enumRef(LANDMARK.id)
const LANDMARK_SPOT = z.strictObject({ text: TEXT, landmark: LANDMARK_NAME, view: VIEW })
// 何も指さない（吹き出しだけを窓の真ん中に出す）
const TEXT_SPOT = z.strictObject({ text: TEXT, view: VIEW })

const TourSpotSchema = z.union([BOOK_SPOT, LANDMARK_SPOT, TEXT_SPOT])
export const TourSpotsSchema = z.array(TourSpotSchema).min(1).max(MAX_SPOTS)
export type TourSpot = z.output<typeof TourSpotSchema>

// 使い方のツアーのスポット: ツアースポットに、文の横に出す絵 picture（列挙 tour-picture の値の id。pictureBelow なら文の下）を足せる物。
// 使い方のツアーだけが持つ（AI やほかのプラグインが始めるツアーのスポットは絵を持たない。useStartTour は TourSpot だけを受ける）
// ランドマークを指すスポットは、ツアー用データのブックか、ツアー用データを見せるスクリーン opens を、ツアーのスクリーンに開いてから見せてもよい（使い方のツアーの値の madeBook・madeScreen を、作った物の id に当てた物）
export type ShownSpot = TourSpot & { picture?: string; pictureBelow?: boolean; opens?: OpenedBook | OpenedScreen }
// ツアー用データのブック book と、開くページ page（無ければ最初のページ）
interface OpenedBook {
  book: string
  page?: string
}
// ツアー用データを見せるスクリーンの定義の id screen と、開くときに渡す値 props
export interface OpenedScreen {
  screen: string
  props?: unknown
}

export const isLandmarkSpot = (s: TourSpot): s is z.output<typeof LANDMARK_SPOT> => "landmark" in s
export const isBookSpot = (s: TourSpot): s is z.output<typeof BOOK_SPOT> => "book" in s

// スポットの並び spots を、左右 2 つのステージに分けて見せるか（どれかのスポットが開く側を言うか）
export const splitTour = (spots: readonly TourSpot[]): boolean => spots.some(s => isBookSpot(s) && s.side !== undefined)
// ブックの中の場所 spot を開く側（分けて見せるツアーで、言わなければ右）
export const sideOf = (spot: TourSpot): TourSide => (isBookSpot(spot) && spot.side) || "right"

// スポットの並びに断る所が無いときの値
export const SPOTS_FIT: unique symbol = Symbol("spots fit")

// スポットの並び spots を受ける前に断る理由（受けてよければ SPOTS_FIT）: 物をページを言わずに指す。機能台帳に無いランドマークは、列挙の印で perform が断る。
// ブックとページが在るか、物がページに在るかは、見せるときに確かめる（無ければ吹き出しだけで続ける）

export function tourSpotsRefused(spots: readonly TourSpot[]): string | typeof SPOTS_FIT {
  for (const [i, s] of spots.entries()) {
    if (isBookSpot(s) && s.ids && !s.page) return `spot ${i + 1} points at ids without its page`
  }
  return SPOTS_FIT
}

// AI に見せるスポットの形の説明（スポットを受けるアクションの aiDescription に足す。view に書ける中の画面の id は言わないので、tourViewsAIDescription と対で使う）
export const TOUR_SPOTS_AI_DESCRIPTION = `A tour spot is {"text"} with one of: {"book", "page"?, "ids"?} (a place in a book: a page, and the things on it to frame; ids need page; without ids, the whole page shown is framed), {"landmark"} (a part of the screen, a value of the enum ${LANDMARK.id}), or nothing more (the text alone in the middle, larger). A landmark spot or a text spot may say "view" (the id of a screen definition, such as @matomezu/base:library-screen, or of a view a screen says it draws inside): before it shows, the window shows that screen (the screen that draws it inside, such as the control center, when one does), and goes back when the tour ends going back. Text is Markdown, ${MAX_SPOT_TEXT} characters at most, ${MAX_SPOTS} spots at most. A spot whose place is not on the screen when shown shows its text alone in the middle. Places in books show in a screen of their own, one stage by default; when a spot says "side" ("left" or "right"), the tour shows two stages side by side: a spot without side shows on the right, and the left starts with what the user had open where the tour started (or in the book screen the user saw last). To keep that on the left and show every spot on the right, say "side": "right" on one spot.`

// AI に見せる、スポットの view に書ける、スクリーンの定義の無い画面の id の説明（スクリーンが定義の viewsInside に名乗った物。アクションの describeArgs で、スポットを受ける引数の説明に足す。TOUR_SPOTS_AI_DESCRIPTION と対で使う）
export function tourViewsAIDescription(catalog: Pick<CoreCatalog, "screens">): string {
  const views = [...catalog.screens.values()].flatMap(s =>
    Object.keys(s.viewsInside ?? {})
      .filter(view => !catalog.screens.has(view))
      .map(view => `${view} (inside ${s.id})`),
  )
  return views.length > 0
    ? `The views a screen says it draws inside, for the view of a tour spot: ${views.join(", ")}.`
    : "No screen says it draws a view inside, for the view of a tour spot."
}
