// ツアースポット: ツアーの 1 つ分。吹き出しの文 text と、指す物（ブックの中の場所か、matomezu 外観枠の物のランドマークか、指さない）。
// ツアーはスポットの並びで、前から順に見せる。指す物が今の画面に無ければ、吹き出しだけを窓の真ん中に出して続ける
import { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import { enumValuesOf } from "../../../core/enum"
import { idRef } from "../../../core/id-ref"
import { LANDMARK } from "../landmark/landmark"

// 1 つのツアーのスポットの数の上限と、吹き出しの文の長さの上限
const MAX_SPOTS = 20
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
// matomezu 外観枠の物を、ランドマーク（列挙 landmark の値の id）で指す
const LANDMARK_NAME = z.string().min(1)
const LANDMARK_SPOT = z.strictObject({ text: TEXT, landmark: LANDMARK_NAME })
// 何も指さない（吹き出しだけを窓の真ん中に出す）
const TEXT_SPOT = z.strictObject({ text: TEXT })

const TourSpotSchema = z.union([BOOK_SPOT, LANDMARK_SPOT, TEXT_SPOT])
export const TourSpotsSchema = z.array(TourSpotSchema).min(1).max(MAX_SPOTS)
export type TourSpot = z.output<typeof TourSpotSchema>

export const isLandmarkSpot = (s: TourSpot): s is z.output<typeof LANDMARK_SPOT> => "landmark" in s
export const isBookSpot = (s: TourSpot): s is z.output<typeof BOOK_SPOT> => "book" in s

// スポットの並び spots を、左右 2 つのステージに分けて見せるか（どれかのスポットが開く側を言うか）
export const splitTour = (spots: readonly TourSpot[]): boolean => spots.some(s => isBookSpot(s) && s.side !== undefined)
// ブックの中の場所 spot を開く側（分けて見せるツアーで、言わなければ右）
export const sideOf = (spot: TourSpot): TourSide => (isBookSpot(spot) && spot.side) || "right"

// スポットの並びに断る所が無いときの値
export const SPOTS_FIT: unique symbol = Symbol("spots fit")

// AI に見せるスポットの並びの形: ランドマークの説明に、機能台帳の値の id と aiDescription を並べる（スポットを受けるアクションの describeArgs）
export function tourSpotsArgs(catalog: Pick<CoreCatalog, "enumValues" | "enums">) {
  const values = enumValuesOf(catalog, LANDMARK.id).map(v => `${v.id}: ${v.aiDescription}`)
  const landmark = LANDMARK_NAME.describe(`One of the landmarks:\n${values.join("\n")}`)
  return z
    .array(z.union([BOOK_SPOT, z.strictObject({ text: TEXT, landmark }), TEXT_SPOT]))
    .min(1)
    .max(MAX_SPOTS)
}

// スポットの並び spots を受ける前に断る理由（受けてよければ SPOTS_FIT）: 物をページを言わずに指す・機能台帳に無いランドマークを指す。
// ブックとページが在るか、物がページに在るかは、見せるときに確かめる（無ければ吹き出しだけで続ける）

export function tourSpotsRefused(
  catalog: Pick<CoreCatalog, "enumValues" | "enums">,
  spots: readonly TourSpot[],
): string | typeof SPOTS_FIT {
  const landmarks = new Set(enumValuesOf(catalog, LANDMARK.id).map(v => v.id))
  for (const [i, s] of spots.entries()) {
    if (isBookSpot(s) && s.ids && !s.page) return `spot ${i + 1} points at ids without its page`
    if (isLandmarkSpot(s) && !landmarks.has(s.landmark))
      return `spot ${i + 1} points at landmark ${s.landmark}, which is not a value of the enum ${LANDMARK.id}`
  }
  return SPOTS_FIT
}

// AI に見せるスポットの形の説明（スポットを受けるアクションの aiDescription に足す）
export const TOUR_SPOTS_AI_DESCRIPTION = `A tour spot is {"text"} with one of: {"book", "page"?, "ids"?} (a place in a book: a page, and the things on it to frame; ids need page), {"landmark"} (a part of the screen, a value of the enum ${LANDMARK.id}), or nothing more (the text alone in the middle). Text is ${MAX_SPOT_TEXT} characters at most, ${MAX_SPOTS} spots at most. A spot whose place is not on the screen when shown shows its text alone in the middle. Places in books show in a screen of their own, one stage by default; when a spot says "side" ("left" or "right"), the tour shows two stages side by side: a spot without side shows on the right, and the left starts with what the user had open where the tour started (or in the book screen the user saw last). To keep that on the left and show every spot on the right, say "side": "right" on one spot.`
