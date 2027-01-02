// 鳥の種類: マスコットの鳥の、絵と動きの組。base が宣言する列挙 bird-kind の値で、base は 5 羽を足し、ほかのプラグインも値を足せる（並びは機能台帳に入った順）。
// 1 つの種類の絵は、歩く絵のシートと顔の丸い絵を 1 組にして、値を足したプラグインが配るファイル（files/）の中の 1 つのフォルダ（data の dir）に置く:
//   sheet.png      歩く絵のシートの陰影と固定色（RGBA。SHEET_SIZE 四角）
//   sheet-mask.png 外羽・内羽・旗の割合（R・G・B。0〜255 が 0〜1。足して 1 以下）
//   face.png       顔の丸い絵の固定色の部分（RGBA。FACE_SIZE 四角）
//   face-mask.png  外羽・内羽・旗の部分の透明度（R・G・B。固定色と足して 255 以下）
//   still.json     止まった鳥の絵（still.ts。data の still が true の種類だけ。無ければ、歩く絵のシートの正面・左・右を見るコマで描く）
// ファイルの名前は BIRD_PICTURE_FILES、組の URL は birdPicturesOf。
// シートのコマの大きさ・並び・足元の位置は、どの種類も同じ（sheets.ts）。素材から書き出すのは scripts/birds.ts。
// 機能台帳に無い値・形に合わない値・絵が読めない種類は、つなぎどり（BIRD_KIND_TSUNAGIDORI）で描く
import { z } from "zod"
import type { MessageKey } from "../../../core/catalog"
import type { CoreCatalog } from "../../../core/core-catalog"
import { enumValuesOf } from "../../../core/enum"
import { splitId } from "../../../core/names"
import { kit } from "../kit"
import type { BASE_MESSAGES } from "../messages"
import { enumRef } from "../utils/enum-ref"
import {
  BIRD_PALETTE,
  type BirdColors,
  BUNCHO_WHITE,
  FALLBACK_COLORS,
  FUKUROU_BLUE,
  INKO_RED,
  paletteColorsOf,
  SUZUME_YELLOW,
  TSUNAGIDORI_GREEN,
} from "./colors"
import { FRAME } from "./sheets"

// 歩き方の体の動き
const GAIT_STYLES = ["walk", "hop", "bounce", "sway"] as const

const SECONDS = z.number().positive()

export const BIRD_KIND = kit.defineEnum({
  id: "bird-kind",
  title: "Bird kind",
  aiDescription:
    "The kinds of the mascot birds: each draws a workroom's bird with its own pictures and moves (the user chooses one for each workroom), and a bird placed on a page as a shape.",
  value: z.strictObject({
    // 絵の組のフォルダ（値を足したプラグインが配るファイルの中の道）
    dir: z.string().regex(/^[a-z0-9_-]+(\/[a-z0-9_-]+)*$/),
    palette: enumRef(BIRD_PALETTE.id), // 元の配色（配色を選んでいないワークルームの鳥の色）
    bodyWidth: z.number().positive().max(FRAME), // 歩くコマの、鳥の旗まで入れた幅（絵の px。歩く距離を決める）
    // 歩き方: 片道の秒・1 コマの秒・仕草の秒と、歩くときの体の動き
    gait: z.strictObject({
      walkSeconds: SECONDS,
      stepSeconds: SECONDS,
      gestureSeconds: SECONDS,
      style: z.enum(GAIT_STYLES),
    }),
    still: z.literal(true).optional(), // 絵の組に止まった鳥の絵（still.json）がある
  }),
})

export type BirdKindData = z.output<typeof BIRD_KIND.value>

const kind = <N extends string>(
  name: N,
  title: keyof typeof BASE_MESSAGES & string,
  aiDescription: string,
  data: BirdKindData,
) => ({
  ...kit.defineEnumValue({ id: `bird-kind-${name}` as const, enum: BIRD_KIND.id, title, aiDescription, data }),
  data,
})

export const BIRD_KIND_TSUNAGIDORI = kind("tsunagidori", "Tsunagidori", "matomezu's own bird, green.", {
  dir: "birds/tsunagidori",
  palette: TSUNAGIDORI_GREEN.id,
  bodyWidth: 99.33,
  gait: { walkSeconds: 6, stepSeconds: 0.32, gestureSeconds: 2.4, style: "walk" },
  still: true,
})

export const BIRD_KIND_VALUES = [
  BIRD_KIND_TSUNAGIDORI,
  kind("inko", "Parakeet", "A parakeet, red.", {
    dir: "birds/inko",
    palette: INKO_RED.id,
    bodyWidth: 92,
    gait: { walkSeconds: 5.6, stepSeconds: 0.26, gestureSeconds: 2.8, style: "bounce" },
    still: true,
  }),
  kind("buncho", "Java sparrow", "A Java sparrow, white.", {
    dir: "birds/buncho",
    palette: BUNCHO_WHITE.id,
    bodyWidth: 93.33,
    gait: { walkSeconds: 6, stepSeconds: 0.22, gestureSeconds: 2.6, style: "walk" },
    still: true,
  }),
  kind("suzume", "Sparrow", "A sparrow, yellow.", {
    dir: "birds/suzume",
    palette: SUZUME_YELLOW.id,
    bodyWidth: 98.33,
    gait: { walkSeconds: 6.4, stepSeconds: 0.23, gestureSeconds: 2.6, style: "hop" },
    still: true,
  }),
  kind("fukurou", "Barn owl", "A barn owl, blue.", {
    dir: "birds/fukurou",
    palette: FUKUROU_BLUE.id,
    bodyWidth: 94,
    gait: { walkSeconds: 8, stepSeconds: 0.48, gestureSeconds: 3.2, style: "sway" },
    still: true,
  }),
] as const

// 鳥の種類の値 id（ワークルームの記録の鳥）。機能台帳に無い値も入る
export type Bird = string

// 描く鳥の種類: 値の id、絵を配るプラグイン、名前の文言の鍵、中身
export interface BirdKind {
  id: Bird
  plugin: string
  title: MessageKey // 値を足したプラグインの文言の鍵
  data: BirdKindData
}

type Catalog = Pick<CoreCatalog, "enumValues" | "enums">

// 鳥の種類の値（id・名前と、形に合った中身）を描く種類にする
const kindOf = (v: { id: string; title: MessageKey }, data: BirdKindData): BirdKind => ({
  id: v.id,
  plugin: splitId(v.id).owner ?? "",
  title: v.title,
  data,
})

export const TSUNAGIDORI_KIND: BirdKind = kindOf(BIRD_KIND_TSUNAGIDORI, BIRD_KIND_TSUNAGIDORI.data)

// 機能台帳の鳥の種類（並びは機能台帳に入った順。形に合わない値は外す）
export const birdsOf = (catalog: Catalog): readonly BirdKind[] =>
  enumValuesOf(catalog, BIRD_KIND.id).flatMap(v => {
    const data = BIRD_KIND.value.safeParse(v.data)
    return data.success ? [kindOf(v, data.data)] : []
  })

// 選べる鳥の id の並び（機能台帳の並び。1 羽も無ければ、つなぎどり 1 羽）。参加のダイアログの初めの鳥と、郵便の鳥のでたらめ選びが使う
export const birdPool = (catalog: Catalog): readonly [Bird, ...Bird[]] => {
  const [first, ...rest] = birdsOf(catalog).map(k => k.id)
  return first === undefined ? [TSUNAGIDORI_KIND.id] : [first, ...rest]
}

// 鳥の並び pool から、random（0 以上 1 未満の数を返す）で 1 羽を選ぶ
export const pickBird = (pool: readonly [Bird, ...Bird[]], random: () => number): Bird =>
  pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))] ?? pool[0]

// 1 羽の絵の組のファイルの名前（値の dir のフォルダの中。scripts/birds.ts もこの名前で書き出す）
export const BIRD_PICTURE_FILES = {
  sheet: "sheet.png",
  sheetMask: "sheet-mask.png",
  face: "face.png",
  faceMask: "face-mask.png",
  still: "still.json",
} as const

// 1 枚の絵: 陰影か固定色の絵と、マスクの絵の URL
export interface Picture {
  body: string
  mask: string
}

// 1 羽の絵の組の URL
export interface BirdPictures {
  sheet: Picture
  face: Picture
}

// 鳥の種類 kind の絵の組の URL（fileUrl はプラグインが配るファイルの URL を作る関数。base の usePluginFileUrl）
export function birdPicturesOf(kind: BirdKind, fileUrl: (plugin: string, path: string) => string): BirdPictures {
  const at = (name: string) => fileUrl(kind.plugin, `${kind.data.dir}/${name}`)
  return {
    sheet: { body: at(BIRD_PICTURE_FILES.sheet), mask: at(BIRD_PICTURE_FILES.sheetMask) },
    face: { body: at(BIRD_PICTURE_FILES.face), mask: at(BIRD_PICTURE_FILES.faceMask) },
  }
}

// 鳥 bird（鳥の種類の値 id）を描く種類。機能台帳に無いか形に合わない値なら、つなぎどり
export const birdKindOf = (catalog: Catalog, bird: string | undefined): BirdKind =>
  birdsOf(catalog).find(k => k.id === bird) ?? TSUNAGIDORI_KIND

// 鳥 bird の配色（palette は配色の値の id。無いか、機能台帳に無い・形に合わない値なら、その鳥の元の配色）
export const birdColors = (catalog: Catalog, bird: string | undefined, palette?: string): BirdColors =>
  paletteColorsOf(catalog, palette) ??
  paletteColorsOf(catalog, birdKindOf(catalog, bird).data.palette) ??
  FALLBACK_COLORS

// 鳥 bird の元の配色の値 id
export const originalPalette = (catalog: Catalog, bird: string | undefined): string =>
  birdKindOf(catalog, bird).data.palette

// 版 2 までの記録の鳥（頭の無い名前）を今の値 id にする。版の移し替えが使うので、種類を足し替えても、この並びは変えない
const V2_BIRD_NAMES: readonly string[] = ["tsunagidori", "inko", "buncho", "suzume", "fukurou"]
export const v2BirdId = (name: string): string => (V2_BIRD_NAMES.includes(name) ? kit.name(`bird-kind-${name}`) : name)

// base の鳥の種類の値の表（拡張ポイント EnumValueTable に書き足す。index.ts）
export type BirdKindTable = { [V in (typeof BIRD_KIND_VALUES)[number] as V["id"]]: V }
