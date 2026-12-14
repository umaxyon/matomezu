// 鳥の配色: 外羽・内羽・旗の 3 色の組。鳥の絵は陰影と 3 つの領域のマスクで持つので、この組を渡せば鳥が何色にでもなる（色を塗るのは paint.tsx）。
// 配色は base が宣言する列挙 bird-palette の値。base は名前の付いた 32 個を足し、ほかのプラグインも値を足せる（並びは機能台帳に入った順）。
// 鳥ごとの元の配色は、値でなく鳥の表（BIRD_ORIGINAL_PALETTE）が持つ。鳥を描く所は配色の値の id を渡す（渡さないか、機能台帳に無い・形に合わない値なら、その鳥の元の配色）
import { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import { enumValuesOf } from "../../../core/enum"
import { kit } from "../kit"
import type { BASE_MESSAGES } from "../messages"
import type { Bird } from "."

const HEX = z.string().regex(/^#[0-9a-fA-F]{6}$/)

export const BIRD_PALETTE = kit.defineEnum({
  id: "bird-palette",
  title: "Bird palette",
  aiDescription:
    "The palettes of the mascot birds: three colors (feather, inner and flag) any bird can be painted with. The user chooses one for each workroom.",
  // 外羽: 頭・背中・翼・尾の主な色。内羽: 顔からお腹などの明るい所。旗: 旗の布（丸い顔の背景も）
  value: z.strictObject({ feather: HEX, inner: HEX, flag: HEX }),
})

export type BirdColors = z.output<typeof BIRD_PALETTE.value>

const palette = <N extends string>(
  name: N,
  title: keyof typeof BASE_MESSAGES & string,
  aiDescription: string,
  feather: string,
  inner: string,
  flag: string,
) => {
  const data: BirdColors = { feather, inner, flag }
  // data を 3 色の型のまま持つ（元の配色を台帳を引かずに読むため）
  return {
    ...kit.defineEnumValue({ id: `bird-palette-${name}` as const, enum: BIRD_PALETTE.id, title, aiDescription, data }),
    data,
  }
}

// 5 羽それぞれの元の配色
const TSUNAGIDORI_GREEN = palette(
  "tsunagidori-green",
  "Tsunagidori Green",
  "Tsunagidori's own green.",
  "#52765A",
  "#C9D0A2",
  "#36A15A",
)
const INKO_RED = palette("inko-red", "Parakeet Red", "The parakeet's own red.", "#873968", "#FBEAD6", "#F63743")
const BUNCHO_WHITE = palette(
  "buncho-white",
  "Java Sparrow White",
  "The Java sparrow's own white.",
  "#434343",
  "#FFF1DE",
  "#FFF9F3",
)
const SUZUME_YELLOW = palette(
  "suzume-yellow",
  "Sparrow Yellow",
  "The sparrow's own yellow.",
  "#B74D29",
  "#FAE6D6",
  "#F6C631",
)
const FUKUROU_BLUE = palette("fukurou-blue", "Owl Blue", "The barn owl's own blue.", "#233C76", "#37BDBB", "#247CFA")

export const BIRD_PALETTE_VALUES = [
  TSUNAGIDORI_GREEN,
  INKO_RED,
  BUNCHO_WHITE,
  SUZUME_YELLOW,
  FUKUROU_BLUE,
  palette("forest", "Forest", "Dark green.", "#235F3D", "#BFD7A4", "#267048"),
  palette("lime", "Lime", "Yellowish green.", "#647E25", "#EDF0B7", "#A6CB38"),
  palette("olive", "Olive", "Olive green.", "#676B23", "#E2E3B0", "#7E821E"),
  palette("orange", "Orange", "Orange.", "#BA6631", "#FFE2B8", "#EF8A32"),
  palette("pink", "Pink", "Pink.", "#B05D79", "#FFE0EA", "#EF8CA8"),
  palette("magenta", "Magenta", "Magenta.", "#92366C", "#F3D1E9", "#C4448D"),
  palette("plum", "Plum", "Dark purple.", "#573457", "#D8C8EF", "#74386C"),
  palette("lilac", "Lilac", "Light purple.", "#8A73B6", "#F1E8FF", "#B5A1EA"),
  palette("violet", "Violet", "Violet.", "#6543A5", "#DAD5F7", "#7951C7"),
  palette("navy", "Navy", "Navy blue.", "#283D70", "#C6DEFA", "#304A8D"),
  palette("sky", "Sky", "Light blue.", "#5B94AC", "#E5F3F3", "#87CDEA"),
  palette("deep-teal", "Deep Teal", "Dark blue green.", "#22575F", "#ABD8C8", "#236B75"),
  palette("turquoise", "Turquoise", "Turquoise.", "#268C83", "#D0F0DA", "#31B9AF"),
  palette("chestnut", "Chestnut", "Brown.", "#69432F", "#EED3AB", "#855236"),
  palette("charcoal", "Charcoal", "Dark gray.", "#3A3C44", "#DCE3EB", "#454852"),
  palette("kingfisher", "Kingfisher", "Blue green with orange and yellow.", "#006986", "#FFAA56", "#F7D981"),
  palette("sakura-mochi", "Sakura Mochi", "Pink with a green flag.", "#A44F69", "#FFDAE5", "#8CB66E"),
  palette("moonlit-night", "Moonlit Night", "Dark blue with yellow.", "#393658", "#F9DA78", "#AABAE8"),
  palette("ramune", "Ramune", "Light blue green with a navy flag.", "#79CEC7", "#FFF7DC", "#31547B"),
  palette("sunflower", "Sunflower", "Yellow with a dark green flag.", "#E5AD24", "#FFF1AD", "#344B44"),
  palette("strawberry-milk", "Strawberry Milk", "Strawberry red with cream.", "#E56871", "#FFF4DD", "#714254"),
  palette("snow-glow", "Snow Glow", "Pale blue white with a navy flag.", "#CFDFEF", "#FCFAEE", "#465E8E"),
  palette("jade", "Jade", "Jade green with a pink flag.", "#167754", "#98E6A9", "#F3B9BC"),
  palette("sunset", "Sunset", "Red orange with a purple flag.", "#A34331", "#FFB991", "#555588"),
  palette("black-sesame", "Black Sesame", "Black gray with a beige flag.", "#383641", "#ACAAA9", "#EBD0A0"),
  palette("wisteria", "Wisteria", "Light purple with a dark flag.", "#AA8DCD", "#FFF2B9", "#4A5069"),
  palette("mint-chocolate", "Mint Chocolate", "Chocolate brown with mint.", "#624235", "#96E0CC", "#EFCAB1"),
] as const

// 鳥ごとの元の配色（値の定義。台帳を引かずに色を読む）。鳥の種類を定義にしたら、鳥の定義のフィールドに移す見込み
const BIRD_ORIGINAL_PALETTE: Readonly<Record<Bird, (typeof BIRD_PALETTE_VALUES)[number]>> = {
  tsunagidori: TSUNAGIDORI_GREEN,
  inko: INKO_RED,
  buncho: BUNCHO_WHITE,
  suzume: SUZUME_YELLOW,
  fukurou: FUKUROU_BLUE,
}

type Catalog = Pick<CoreCatalog, "enumValues" | "enums">

// 配色の値 id の 3 色（機能台帳に無いか形に合わなければ undefined）
function paletteColorsOf(catalog: Catalog, id: string | undefined): BirdColors | undefined {
  if (id === undefined) return undefined
  const value = enumValuesOf(catalog, BIRD_PALETTE.id).find(v => v.id === id)
  const data = BIRD_PALETTE.value.safeParse(value?.data)
  return data.success ? data.data : undefined
}

// 鳥 bird の配色（palette は配色の値の id。無いか、機能台帳に無い・形に合わない値なら、その鳥の元の配色）
export const birdColors = (catalog: Catalog, bird: Bird, palette?: string): BirdColors =>
  paletteColorsOf(catalog, palette) ?? BIRD_ORIGINAL_PALETTE[bird].data

// 鳥 bird の元の配色の値 id
export const originalPalette = (bird: Bird): string => BIRD_ORIGINAL_PALETTE[bird].id

// 機能台帳の配色（並びは機能台帳に入った順。形に合わない値は外す）。title は値を足したプラグインの文言の鍵
export const birdPalettesOf = (catalog: Catalog) =>
  enumValuesOf(catalog, BIRD_PALETTE.id).flatMap(v => {
    const colors = BIRD_PALETTE.value.safeParse(v.data)
    return colors.success ? [{ id: v.id, title: v.title, colors: colors.data }] : []
  })

// 版 1 のワークルームの配色（頭の無い名前）を今の値 id にする。版の移し替えが使うので、値を足し替えても、この並びは変えない
const V1_PALETTE_NAMES: readonly string[] = [
  "tsunagidori-green",
  "inko-red",
  "buncho-white",
  "suzume-yellow",
  "fukurou-blue",
  "forest",
  "lime",
  "olive",
  "orange",
  "pink",
  "magenta",
  "plum",
  "lilac",
  "violet",
  "navy",
  "sky",
  "deep-teal",
  "turquoise",
  "chestnut",
  "charcoal",
  "kingfisher",
  "sakura-mochi",
  "moonlit-night",
  "ramune",
  "sunflower",
  "strawberry-milk",
  "snow-glow",
  "jade",
  "sunset",
  "black-sesame",
  "wisteria",
  "mint-chocolate",
]
export const v1PaletteId = (name: string): string =>
  V1_PALETTE_NAMES.includes(name) ? kit.name(`bird-palette-${name}`) : name

// base の配色の値の表（拡張ポイント EnumValueTable に書き足す。index.ts）
export type BirdPaletteTable = { [V in (typeof BIRD_PALETTE_VALUES)[number] as V["id"]]: V }
