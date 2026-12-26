// 文字列を、見た目の 1 字（書記素）の並びに割る。絵文字の並び（ZWJ でつないだ物・肌色・異体字セレクタ・国旗・キーキャップ・タグ）と、
// 結合文字の付いた字と、字母に分けて書いたハングルの音節を 1 字に束ねる。常駐のエンジン（goja）には Intl.Segmenter が無く、正規表現の Unicode の性質は画面とエンジンで版がずれ得るので、
// 符号の範囲だけで決める（画面でも常駐でも同じ字に割れる）。Unicode の書記素の決まり（UAX #29）のうち、matomezu が描く字に要る所だけを写す

import { EMOJI_BASES, EMOJI_SINGLES } from "./emoji-singles"

const ZWJ = 0x200d

// 前の字に付き、それだけでは幅を持たない符号: 結合文字・異体字セレクタ・キーキャップの囲み・タグ・ZWJ
export function zeroWidth(cp: number): boolean {
  return (
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0x3099 && cp <= 0x309a) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    (cp >= 0xe0020 && cp <= 0xe007f) ||
    (cp >= 0xe0100 && cp <= 0xe01ef) ||
    cp === ZWJ
  )
}

// 前の字に付く符号: 幅を持たない符号と、肌色
const extends_ = (cp: number) => zeroWidth(cp) || (cp >= 0x1f3fb && cp <= 0x1f3ff)

// ハングルの字母（初声・中声・終声）と、終声の無い音節
const leading = (cp: number) => (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0xa960 && cp <= 0xa97c)
const vowel = (cp: number) => (cp >= 0x1160 && cp <= 0x11a7) || (cp >= 0xd7b0 && cp <= 0xd7c6)
const trailing = (cp: number) => (cp >= 0x11a8 && cp <= 0x11ff) || (cp >= 0xd7cb && cp <= 0xd7fb)
const syllable = (cp: number) => cp >= 0xac00 && cp <= 0xd7a3
const openSyllable = (cp: number) => syllable(cp) && (cp - 0xac00) % 28 === 0

// 分けて書いたハングルの字母 cp が、前の符号 prev と同じ音節に入るか
function joinsSyllable(prev: number, cp: number): boolean {
  // 仮名と漢字は、字母を見ずに外す（常駐のエンジンでは 1 字ごとの計算が重い）
  if (prev < 0x1100 || cp < 0x1100 || (cp >= 0x3000 && cp < 0xa960)) return false
  if (leading(prev)) return leading(cp) || vowel(cp) || syllable(cp)
  if (vowel(prev) || openSyllable(prev)) return vowel(cp) || trailing(cp)
  return (trailing(prev) || syllable(prev)) && trailing(cp)
}

const regional = (cp: number) => cp >= 0x1f1e6 && cp <= 0x1f1ff

// 見た目の 1 字の並び
export function graphemes(text: string): string[] {
  const out: string[] = []
  let cur = ""
  let prev = -1 // 今の字の最後の符号
  let regionals = 0 // 今の字の地域指標の数
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number
    const join =
      cur !== "" &&
      ((prev === 0x0d && cp === 0x0a) ||
        (extends_(cp) && prev !== 0x0a && prev !== 0x0d) ||
        prev === ZWJ ||
        joinsSyllable(prev, cp) ||
        (regional(cp) && regionals === 1))
    if (join) {
      cur += ch
    } else {
      if (cur !== "") out.push(cur)
      cur = ch
      regionals = 0
    }
    if (regional(cp)) regionals++
    prev = cp
  }
  if (cur !== "") out.push(cur)
  return out
}

// 符号 cp が表 runs（続く符号の並び [最初の符号, 数] の平たい並び）にあるか（二分探索）
function inRuns(runs: readonly number[], cp: number): boolean {
  let lo = 0
  let hi = runs.length / 2 - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const start = runs[mid * 2] as number
    if (cp < start) hi = mid - 1
    else if (cp >= start + (runs[mid * 2 + 1] as number)) lo = mid + 1
    else return true
  }
  return false
}

// 絵で描く字か: 1 つの符号で絵文字になる字か、絵文字の並び。幅は、どの絵柄のセットでも 1 em。幅の計算と描く所の両方がこれで決める
export function emojiGlyph(g: string): boolean {
  const first = g.codePointAt(0) as number
  if (g.length === (first > 0xffff ? 2 : 1)) return inRuns(EMOJI_SINGLES, first)
  return (inRuns(EMOJI_SINGLES, first) || inRuns(EMOJI_BASES, first)) && emojiSequence(g)
}

// 2 つ以上の符号でできた字が、絵文字を作る符号を含むか（頭の字は emojiGlyph が確かめる）
function emojiSequence(g: string): boolean {
  for (const ch of g) if (joins(ch.codePointAt(0) as number)) return true
  return false
}

// 文字列に絵で描く字があり得るか: それだけで絵文字になる字か、並びを作る符号（FE0F・ZWJ・20E3・地域指標・肌色・タグ）を含む。
// 偽なら emojiGlyph の字は 1 つも無い（割らずに字のまま描いてよい）
export function mayHaveEmoji(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number
    if (cp < ZWJ) continue // 絵文字の字と並びを作る符号は、どれも ZWJ 以上
    if (inRuns(EMOJI_SINGLES, cp) || joins(cp)) return true
  }
  return false
}

// 並びを作る符号
function joins(cp: number): boolean {
  return (
    cp === 0xfe0f ||
    cp === ZWJ ||
    cp === 0x20e3 ||
    regional(cp) ||
    (cp >= 0x1f3fb && cp <= 0x1f3ff) ||
    (cp >= 0xe0020 && cp <= 0xe007f)
  )
}

// 絵文字の字の画像のファイル名（どの絵文字セットもこの名前に揃えて置く）: emoji_u と、符号を 16 進（4 桁以上の小文字）で _ でつなぐ。FE0F は入れない
export const emojiFileName = (g: string) =>
  `emoji_u${[...g]
    .map(ch => ch.codePointAt(0) as number)
    .filter(cp => cp !== 0xfe0f)
    .map(cp => cp.toString(16).padStart(4, "0"))
    .join("_")}.svg`
