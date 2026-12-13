// 文字の装飾を書き換える: 本文を字ごとの装飾の並びにし、平文の位置（記号を数えない字の位置。改行も 1 字）で字を書き足し・装飾を付け替え、
// 本文の文字列（rich.ts の記号の形）に戻す。見たまま編集する入力Form（RichInput）が使う
import {
  headEscapeAt,
  headSourceOf,
  PLAIN_HEAD,
  parseRich,
  type RichLine,
  type RichMarks,
  type Run,
  sourceHeadOf,
  stringifyRich,
} from "./rich"

// 字 1 つと、その装飾（color は文字の色の id。改行は装飾なし）
export interface StyledChar {
  ch: string
  bold: boolean
  marker: boolean
  color: string | null
}
export type Style = Omit<StyledChar, "ch">

// 付ける装飾: 太字、マーカー、文字の色（文字の色の id）、色を外す
export type Decoration = { bold: true } | { marker: true } | { color: string } | { color: null }

const PLAIN: Style = { bold: false, marker: false, color: null }

// 字の並び styles の全部に装飾 d を付けるときの、付け替える装飾。全部にもう付いていれば外す（太字・マーカー・同じ色）。違う色なら替える
function toggled(styles: readonly Style[], d: Decoration): Partial<Style> {
  if ("bold" in d) return { bold: !styles.every(c => c.bold) }
  if ("marker" in d) return { marker: !styles.every(c => c.marker) }
  return { color: d.color !== null && styles.every(c => c.color === d.color) ? null : d.color }
}

// 本文 text を字ごとの装飾の並びにする。点・番号を読む本文（marks が rich-heads）では、行の頭の点・番号の記号を装飾の無い字のまま並べ、
// 点・番号に読める字のままの行には、記号をただの字にする \ を見せる（textOf で同じ本文に戻る）
export function charsOf(text: string, marks: RichMarks): StyledChar[] {
  return parseRich(text, marks).flatMap((line, i) => [
    ...(i > 0 ? [{ ch: "\n", ...PLAIN }] : []),
    ...[...headSourceOf(line.head)].map(ch => ({ ch, ...PLAIN })),
    ...lineChars(line, marks),
  ])
}

function lineChars(line: RichLine, marks: RichMarks): StyledChar[] {
  const chars = line.runs.flatMap(r => [...r.text].map(ch => ({ ch, bold: r.bold, marker: r.marker, color: r.color })))
  if (marks !== "rich-heads" || line.head.kind === "item") return chars
  const at = headEscapeAt(chars.map(c => c.ch).join(""))
  return at < 0 ? chars : [...chars.slice(0, at), { ch: "\\", ...PLAIN }, ...chars.slice(at)]
}

// 字の並びを本文の文字列に戻す（charsOf の逆）。点・番号を読む本文では、行の頭の点・番号の記号は装飾を付けても記号のまま読む
export function textOf(chars: readonly StyledChar[], marks: RichMarks): string {
  const lines: StyledChar[][] = [[]]
  for (const c of chars) {
    if (c.ch === "\n") lines.push([])
    else (lines.at(-1) as StyledChar[]).push(c)
  }
  return stringifyRich(
    lines.map(line => lineOf(line, marks)),
    marks,
  )
}

function lineOf(chars: readonly StyledChar[], marks: RichMarks): RichLine {
  const runs = (cs: readonly StyledChar[]): Run[] =>
    cs.map(c => ({ text: c.ch, bold: c.bold, marker: c.marker, color: c.color }))
  if (marks !== "rich-heads") return { head: PLAIN_HEAD, runs: runs(chars), end: "apart" }
  const lead = sourceHeadOf(chars.map(c => c.ch).join(""))
  if (lead.kind === "head") return { head: lead.head, runs: runs(chars.slice(lead.len)), end: "apart" }
  if (lead.kind === "escape")
    return { head: PLAIN_HEAD, runs: runs([...chars.slice(0, lead.at), ...chars.slice(lead.at + 1)]), end: "apart" }
  return { head: PLAIN_HEAD, runs: runs(chars), end: "apart" }
}

// 装飾を付けたあとの装飾: 太字とマーカーは裏返し、色は同じ色か色なしなら外し、違う色なら替える
export function styled(base: Style, d: Decoration): Style {
  if ("bold" in d) return { ...base, bold: !base.bold }
  if ("marker" in d) return { ...base, marker: !base.marker }
  return { ...base, color: d.color === null || d.color === base.color ? null : d.color }
}

// 範囲 [start, end) の字に装飾を付ける。範囲の字が全部もう付いていれば外す（太字・マーカー・同じ色）。違う色なら替える。改行には付けない
export function restyle(chars: readonly StyledChar[], start: number, end: number, d: Decoration): StyledChar[] {
  const inside = chars.slice(start, end).filter(c => c.ch !== "\n")
  if (inside.length === 0) return [...chars]
  const to = toggled(inside, d)
  return chars.map((c, i) => (i >= start && i < end && c.ch !== "\n" ? { ...c, ...to } : c))
}

// 範囲 [start, end) を、装飾 style の字 text に置き換える（改行の字には装飾を付けない）
export function insertChars(
  chars: readonly StyledChar[],
  start: number,
  end: number,
  text: string,
  style: Style,
): StyledChar[] {
  const added = [...text].map(ch => (ch === "\n" ? { ch, ...PLAIN } : { ch, ...style }))
  return [...chars.slice(0, start), ...added, ...chars.slice(end)]
}

// 位置 at に書き足す字の装飾: 前の字（改行なら後ろの字）の装飾を継ぐ
export function styleAt(chars: readonly StyledChar[], at: number): Style {
  const prev = chars[at - 1]
  const c = prev && prev.ch !== "\n" ? prev : chars[at]
  return c && c.ch !== "\n" ? { bold: c.bold, marker: c.marker, color: c.color } : PLAIN
}
