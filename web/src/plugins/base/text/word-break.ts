// 語の途中の折り目: 幅で折った行（RichLine の end が joined）の終わりの字と次の行の頭の字が、同じ語の字か。
// 常駐のエンジン（goja）には Intl.Segmenter が無いので、辞書でなく字の種類で見る: カタカナどうし（長音・小書きを含む）、漢字どうし（々を含む）、
// 英数字の語の字どうし（折り返しは英数字の語を 1 単位にするので、そこで折れるのは 1 行に収まらない語を字で切った所だけ）。
// 平仮名どうし・字の種類が変わる所（送り仮名・数と単位の間など）・・（中黒）の前後は、語の切れ目とみなす
import { graphemes } from "./graphemes"
import { plainOf, type RichLine } from "./rich"
import { WORD } from "./text"

// 字の種類（語の途中かを見分ける物だけ）
type CharKind = "katakana" | "kanji" | "word" | "other"

// 長音（ー・ｰ）は Script=Common なので別に数える。・は語の切れ目なので入れない
const KATAKANA = /^[\p{Script=Katakana}ーｰ]$/u
const KANJI = /^\p{Script=Han}$/u

function kindOf(ch: string): CharKind {
  if (ch === "・" || ch === "･") return "other"
  if (KATAKANA.test(ch)) return "katakana"
  if (KANJI.test(ch)) return "kanji"
  if (WORD.test(ch)) return "word"
  return "other"
}

// 物の中の 1 か所の、描いた行（… で切った物はそのまま。出さない行は入れない）。part は検索単位の名前
export interface ShownLines {
  part: string
  lines: readonly RichLine[]
}

// 語の途中の折り目 1 つ: 折った行の終わりの、語の字の続き before と、次の行の頭の続き after
export interface BrokenWord {
  before: string
  after: string
}

// 同じ種類の字の続きは、この字数までを見せる
const SHOWN = 20

// 字の並び chars の、kind の字の続き（fromEnd なら終わりから）
function runOf(chars: readonly string[], kind: CharKind, fromEnd: boolean): string {
  const out: string[] = []
  const at = (i: number) => chars[fromEnd ? chars.length - 1 - i : i] as string
  for (let i = 0; i < chars.length && out.length < SHOWN && kindOf(at(i)) === kind; i++) out.push(at(i))
  return (fromEnd ? out.reverse() : out).join("")
}

// 行 lines（描いた行。wrapRich の答えを … で切った物でもよい）の、語の途中の折り目（上から）
export function brokenWordsIn(lines: readonly RichLine[]): BrokenWord[] {
  return lines.flatMap((line, n) => {
    const next = lines[n + 1]
    if (line.end !== "joined" || !next) return []
    const end = graphemes(plainOf(line))
    const head = graphemes(plainOf(next))
    const last = end.at(-1)
    const first = head[0]
    if (last === undefined || first === undefined) return []
    const kind = kindOf(last)
    if (kind === "other" || kind !== kindOf(first)) return []
    return [{ before: runOf(end, kind, true), after: runOf(head, kind, false) }]
  })
}
