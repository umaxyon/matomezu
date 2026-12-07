// CSS の色の書き方の一部を、ブラウザが描くのと同じ色に計算する（AI に、描いた色を #rrggbb で見せるため。ブラウザの計算をまねる）。
// 読めるのは #rrggbb・#rrggbbaa・rgb()・rgba()・color-mix(in srgb, …)・var(--名前) と var(--名前, 代わり)。ほかの書き方は COLOR_UNKNOWN

// 色（0〜255 の赤・緑・青と、0〜1 の不透明度）
export interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

// 計算できない色（読めない書き方・無い変数）
export const COLOR_UNKNOWN = "unknown"

// CSS 変数の名前（--x）から、その値（CSS の文字列。無ければ undefined）
export type CssVars = (name: string) => string | undefined

// 文字列 s の、括弧の外のカンマで分けた並び（前後の空白は外す）
function splitTop(s: string, sep: string): string[] {
  const out: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === "(") depth++
    else if (c === ")") depth--
    else if (c === sep && depth === 0) {
      out.push(s.slice(from, i).trim())
      from = i + 1
    }
  }
  out.push(s.slice(from).trim())
  return out
}

// 関数の書き方 name(…) の中身（name でなければ undefined）
function callArgs(s: string, name: string): string | undefined {
  return s.startsWith(`${name}(`) && s.endsWith(")") ? s.slice(name.length + 1, -1) : undefined
}

// 割合の書き方（5% や var(--x)）の 0〜1 の値
function percentOf(s: string, vars: CssVars): number | typeof COLOR_UNKNOWN {
  const v = substitute(s, vars)
  if (v === COLOR_UNKNOWN) return COLOR_UNKNOWN
  const m = /^(-?[\d.]+)%$/.exec(v)
  return m ? Number(m[1]) / 100 : COLOR_UNKNOWN
}

// var(…) だけの値を、その変数の値に置き換える（var でなければそのまま）
function substitute(s: string, vars: CssVars): string | typeof COLOR_UNKNOWN {
  const inner = callArgs(s.trim(), "var")
  if (inner === undefined) return s.trim()
  const [name, ...rest] = splitTop(inner, ",")
  const value = vars(name ?? "")
  if (value !== undefined) return substitute(value, vars)
  return rest.length > 0 ? substitute(rest.join(","), vars) : COLOR_UNKNOWN
}

const clamp255 = (n: number) => Math.min(255, Math.max(0, n))

function hexColor(s: string): Rgba | typeof COLOR_UNKNOWN {
  const short = /^#([0-9a-f]{3,4})$/i.exec(s)?.[1] // #rgb・#rgba は、1 桁ずつ 2 つ重ねた #rrggbb・#rrggbbaa
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(short ? `#${[...short].map(c => c + c).join("")}` : s)
  if (!m) return COLOR_UNKNOWN
  const n = Number.parseInt(m[1] as string, 16)
  const a = m[2] === undefined ? 1 : Number.parseInt(m[2], 16) / 255
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a }
}

// rgb()・rgba() の中身（カンマ区切りか、空白区切りに / 不透明度）
function rgbColor(inner: string): Rgba | typeof COLOR_UNKNOWN {
  const [main, slash] = inner.split("/")
  const parts = (main as string).includes(",") ? splitTop(main as string, ",") : (main as string).trim().split(/\s+/)
  const alpha = slash !== undefined ? slash.trim() : parts.length === 4 ? (parts.pop() as string) : "1"
  if (parts.length !== 3) return COLOR_UNKNOWN
  const channels = parts.map(p => (p.endsWith("%") ? (Number(p.slice(0, -1)) * 255) / 100 : Number(p)))
  const a = alpha.endsWith("%") ? Number(alpha.slice(0, -1)) / 100 : Number(alpha)
  if (channels.some(Number.isNaN) || Number.isNaN(a)) return COLOR_UNKNOWN
  const [r, g, b] = channels.map(clamp255) as [number, number, number]
  return { r, g, b, a: Math.min(1, Math.max(0, a)) }
}

// color-mix(in srgb, A p%, B q%) の中身: 割合を足して 100% にそろえ（片方だけなら残りがもう片方、無ければ半分ずつ）、不透明度を掛けた色で混ぜる。
// 割合の和が 100% に足りなければ、その分だけ不透明度を下げる
function mixColor(inner: string, vars: CssVars): Rgba | typeof COLOR_UNKNOWN {
  const [space, first, second] = splitTop(inner, ",")
  if (space !== "in srgb" || first === undefined || second === undefined) return COLOR_UNKNOWN
  const sides = [first, second].map(side => {
    const words = splitTop(side, " ").filter(w => w !== "")
    const last = words.at(-1) as string
    const p = words.length > 1 ? percentOf(last, vars) : undefined
    const color = parseCssColor(words.length > 1 ? words.slice(0, -1).join(" ") : side, vars)
    return { color, p }
  })
  const [x, y] = sides as [(typeof sides)[0], (typeof sides)[0]]
  if (x.color === COLOR_UNKNOWN || y.color === COLOR_UNKNOWN || x.p === COLOR_UNKNOWN || y.p === COLOR_UNKNOWN)
    return COLOR_UNKNOWN
  const p1 = x.p ?? (y.p === undefined ? 0.5 : 1 - y.p)
  const p2 = y.p ?? 1 - p1
  const sum = p1 + p2
  if (sum <= 0) return COLOR_UNKNOWN
  const w1 = p1 / sum
  const w2 = p2 / sum
  const a = x.color.a * w1 + y.color.a * w2
  const channel = (k: "r" | "g" | "b") =>
    a === 0
      ? 0
      : ((x.color as Rgba)[k] * (x.color as Rgba).a * w1 + (y.color as Rgba)[k] * (y.color as Rgba).a * w2) / a
  return { r: channel("r"), g: channel("g"), b: channel("b"), a: a * Math.min(1, sum) }
}

// CSS の色の書き方 text の色（CSS 変数は vars で引く。計算できなければ COLOR_UNKNOWN）
export function parseCssColor(text: string, vars: CssVars): Rgba | typeof COLOR_UNKNOWN {
  const s = substitute(text, vars)
  if (s === COLOR_UNKNOWN) return COLOR_UNKNOWN
  if (s.startsWith("#")) return hexColor(s)
  if (s.toLowerCase() === "transparent") return { r: 0, g: 0, b: 0, a: 0 }
  const rgb = callArgs(s, "rgb") ?? callArgs(s, "rgba")
  if (rgb !== undefined) return rgbColor(rgb)
  const mix = callArgs(s, "color-mix")
  if (mix !== undefined) return mixColor(mix, vars)
  return COLOR_UNKNOWN
}

// 色 c を、不透明な色 under の上に重ねて見える色
export function over(c: Rgba, under: Rgba): Rgba {
  const mix = (k: "r" | "g" | "b") => c[k] * c.a + under[k] * (1 - c.a)
  return { r: mix("r"), g: mix("g"), b: mix("b"), a: 1 }
}

// 色の #rrggbb（不透明度は見ない。透ける色は先に over で重ねる）
export const hexOf = (c: Rgba): string =>
  `#${[c.r, c.g, c.b].map(n => Math.round(clamp255(n)).toString(16).padStart(2, "0")).join("")}`
