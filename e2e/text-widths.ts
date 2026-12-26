// 字の幅を確かめる e2e の本文と、その字の幅を core で計算した表。表は scripts/e2e-build.ts が e2e の前に作る（e2e は web/src の値を読まないため）
import { readFileSync } from "node:fs"

export const BODY =
  "matomezu は図を描く道具です。「箱」の本文は、幅に合わせて折り返し、高さに収まらない分は切ります。Noto Sans JP で描きます。"

// 表の字の大きさと太さ
export const BODY_FONT = { size: 13, weight: 400 } as const

// ページの字の字体（日本語・韓国語・簡体字・繁体字）で幅を確かめる字: ハングルと空白・簡体字だけの字・繁体字だけの字・英字のあとの … ⋯・
// 字体の間や言語ごとの置き換えで幅の変わる字（— ⸺ “ ” ‘ ’ · •）・
// 印や字母を分けて書いた字（NFD。配る字体の合成した字で描かれる物だけ。Ơ などは端末の字体で描かれ、幅が端末で変わる）。表には太さごとに「太さ:字」で載せる
export const PAGE_FONT_SAMPLES = [
  "한국어 문장을 씁니다",
  "这个简体字说话",
  "這個繁體字說話",
  "abc… def⋯ ghi",
  '—⸺“引用”‘a’"x"',
  "日本語のかな、カナ。·•",
  "Tiếng Việt Åéñй Ứ".normalize("NFD"),
  "がぎパ 한국어".normalize("NFD"),
] as const
export const PAGE_FONT_WEIGHTS = [400, 700] as const
// 測る字の大きさ: 1 em を 1000 px にすると、字の幅が表の値（整数）そのものになり、ブラウザが字ごとに px に丸めても変わらない
export const PAGE_FONT_SIZE = 1000
export const pageFontKey = (weight: number, text: string): string => `${weight}:${text}`

// 表のファイル: BODY の切り出し（末尾に … を付けた物も）ごとの、BODY_FONT での幅（px）
export const TEXT_WIDTHS_FILE = "e2e/.text-widths.json"

// 表に載せる文字列: BODY のどこからどこまでを切り出した物と、その末尾に … を付けた物
export const bodyPieces = (): string[] => {
  const chars = [...BODY]
  return chars.flatMap((_, from) =>
    chars.slice(from).flatMap((_, n) => {
      const piece = chars.slice(from, from + n + 1).join("")
      return [piece, `${piece}…`]
    }),
  )
}

// core で計算した幅（無い文字列は undefined）
export const coreWidthOf = (() => {
  let table: Record<string, number> | undefined
  return (text: string): number | undefined => {
    table ??= JSON.parse(readFileSync(TEXT_WIDTHS_FILE, "utf8")) as Record<string, number>
    return table[text]
  }
})()
