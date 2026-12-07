// 鳥の配色: 外羽・内羽・旗の 3 色の組。鳥の絵は陰影と 3 つの領域のマスクで持つので、この組を渡せば鳥が何色にでもなる（色を塗るのは paint.tsx）。
// 名前の付いた 32 個の配色（BIRD_PALETTES）が定数で、先頭の 5 つは 5 羽それぞれの元の配色。鳥を描く所は配色の id を渡す（渡さなければ、その鳥の元の配色）
import type { Bird } from "."

export interface BirdColors {
  feather: string // 外羽: 頭・背中・翼・尾の主な色
  inner: string // 内羽: 顔からお腹などの明るい所
  flag: string // 旗の布（丸い顔の背景も）
}

export interface BirdPalette {
  id: string
  colors: BirdColors
  bird?: Bird // その鳥の元の配色なら、その鳥
}

const palette = (id: string, feather: string, inner: string, flag: string, bird?: Bird): BirdPalette => ({
  id,
  colors: { feather, inner, flag },
  ...(bird ? { bird } : {}),
})

export const BIRD_PALETTES: readonly BirdPalette[] = [
  palette("tsunagidori-green", "#52765A", "#C9D0A2", "#36A15A", "tsunagidori"),
  palette("inko-red", "#873968", "#FBEAD6", "#F63743", "inko"),
  palette("buncho-white", "#434343", "#FFF1DE", "#FFF9F3", "buncho"),
  palette("suzume-yellow", "#B74D29", "#FAE6D6", "#F6C631", "suzume"),
  palette("fukurou-blue", "#233C76", "#37BDBB", "#247CFA", "fukurou"),
  palette("forest", "#235F3D", "#BFD7A4", "#267048"),
  palette("lime", "#647E25", "#EDF0B7", "#A6CB38"),
  palette("olive", "#676B23", "#E2E3B0", "#7E821E"),
  palette("orange", "#BA6631", "#FFE2B8", "#EF8A32"),
  palette("pink", "#B05D79", "#FFE0EA", "#EF8CA8"),
  palette("magenta", "#92366C", "#F3D1E9", "#C4448D"),
  palette("plum", "#573457", "#D8C8EF", "#74386C"),
  palette("lilac", "#8A73B6", "#F1E8FF", "#B5A1EA"),
  palette("violet", "#6543A5", "#DAD5F7", "#7951C7"),
  palette("navy", "#283D70", "#C6DEFA", "#304A8D"),
  palette("sky", "#5B94AC", "#E5F3F3", "#87CDEA"),
  palette("deep-teal", "#22575F", "#ABD8C8", "#236B75"),
  palette("turquoise", "#268C83", "#D0F0DA", "#31B9AF"),
  palette("chestnut", "#69432F", "#EED3AB", "#855236"),
  palette("charcoal", "#3A3C44", "#DCE3EB", "#454852"),
  palette("kingfisher", "#006986", "#FFAA56", "#F7D981"),
  palette("sakura-mochi", "#A44F69", "#FFDAE5", "#8CB66E"),
  palette("moonlit-night", "#393658", "#F9DA78", "#AABAE8"),
  palette("ramune", "#79CEC7", "#FFF7DC", "#31547B"),
  palette("sunflower", "#E5AD24", "#FFF1AD", "#344B44"),
  palette("strawberry-milk", "#E56871", "#FFF4DD", "#714254"),
  palette("snow-glow", "#CFDFEF", "#FCFAEE", "#465E8E"),
  palette("jade", "#167754", "#98E6A9", "#F3B9BC"),
  palette("sunset", "#A34331", "#FFB991", "#555588"),
  palette("black-sesame", "#383641", "#ACAAA9", "#EBD0A0"),
  palette("wisteria", "#AA8DCD", "#FFF2B9", "#4A5069"),
  palette("mint-chocolate", "#624235", "#96E0CC", "#EFCAB1"),
]

export const BIRD_PALETTE_IDS = BIRD_PALETTES.map(p => p.id) as [string, ...string[]]

// 鳥ごとの元の配色
export const BIRD_ORIGINAL = Object.fromEntries(
  BIRD_PALETTES.flatMap(p => (p.bird ? [[p.bird, p.colors]] : [])),
) as Readonly<Record<Bird, BirdColors>>

// 鳥 bird の配色（palette は BIRD_PALETTES の id。無ければ、その鳥の元の配色）
export function birdColors(bird: Bird, paletteId?: string): BirdColors {
  return BIRD_PALETTES.find(p => p.id === paletteId)?.colors ?? BIRD_ORIGINAL[bird]
}

// 鳥 bird の元の配色の id
export const originalPalette = (bird: Bird): string => BIRD_PALETTES.find(p => p.bird === bird)?.id ?? ""

// 配色の名前の文言の鍵（画面に出すときは t() を通す）
export const PALETTE_TITLES = {
  "tsunagidori-green": "Tsunagidori Green",
  "inko-red": "Parakeet Red",
  "buncho-white": "Java Sparrow White",
  "suzume-yellow": "Sparrow Yellow",
  "fukurou-blue": "Owl Blue",
  forest: "Forest",
  lime: "Lime",
  olive: "Olive",
  orange: "Orange",
  pink: "Pink",
  magenta: "Magenta",
  plum: "Plum",
  lilac: "Lilac",
  violet: "Violet",
  navy: "Navy",
  sky: "Sky",
  "deep-teal": "Deep Teal",
  turquoise: "Turquoise",
  chestnut: "Chestnut",
  charcoal: "Charcoal",
  kingfisher: "Kingfisher",
  "sakura-mochi": "Sakura Mochi",
  "moonlit-night": "Moonlit Night",
  ramune: "Ramune",
  sunflower: "Sunflower",
  "strawberry-milk": "Strawberry Milk",
  "snow-glow": "Snow Glow",
  jade: "Jade",
  sunset: "Sunset",
  "black-sesame": "Black Sesame",
  wisteria: "Wisteria",
  "mint-chocolate": "Mint Chocolate",
} as const
