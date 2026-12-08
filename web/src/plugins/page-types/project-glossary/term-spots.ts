// 用語の道具の当て方: 文の中の、用語集の用語の在る所（元の文の位置）を探す。長い用語を先に、左から重ねずに当てる。
// 全角と半角・大文字と小文字をそろえ（match.ts の plainWord と同じ NFKC と小文字）、空白は飛ばして当てる。英字と数字で始まる・終わる用語は、
// 元の文で前・後ろも英字か数字なら当てない（語の途中には当てない）
import type { Term } from "./glossary"

// 当たり 1 つ: 元の文の start から end の前まで（UTF-16 の位置）が、用語 term
interface TermSpot {
  start: number
  end: number
  term: Term
}

// 文から当たりを探す関数
export type TermFinder = (text: string) => readonly TermSpot[]

const WORD_CHAR = /[\p{L}\p{N}_]/u
const LATIN = /[a-z0-9_]/

// 文 text の 1 字ずつを、そろえた形にした並び: そろえた字と、その字の元の文の位置（空白は除く）
function plainChars(text: string): { plain: string; from: number[]; to: number[] } {
  let plain = ""
  const from: number[] = []
  const to: number[] = []
  let i = 0
  for (const ch of text) {
    const next = i + ch.length
    if (!/\s/u.test(ch))
      for (const c of ch.normalize("NFKC").toLowerCase()) {
        if (/\s/u.test(c)) continue
        plain += c
        for (let k = 0; k < c.length; k++) {
          from.push(i)
          to.push(next)
        }
      }
    i = next
  }
  return { plain, from, to }
}

const plainOf = (word: string): string => plainChars(word).plain

// 用語の並び terms から、当たりを探す関数を作る（同じ形にそろう用語が 2 つ以上あれば、先の行）
export function termFinderOf(terms: readonly Term[]): TermFinder {
  const byPlain = new Map<string, Term>()
  for (const t of terms) {
    const p = plainOf(t.term)
    if (p !== "" && !byPlain.has(p)) byPlain.set(p, t)
  }
  // そろえた形の初めの字ごとの用語（長い順）
  const byHead = new Map<string, string[]>()
  for (const p of [...byPlain.keys()].sort((a, b) => b.length - a.length)) {
    const head = p[0] as string
    byHead.set(head, [...(byHead.get(head) ?? []), p])
  }
  return text => {
    const { plain, from, to } = plainChars(text)
    const spots: TermSpot[] = []
    let i = 0
    while (i < plain.length) {
      const hit = (byHead.get(plain[i] as string) ?? []).find(p => {
        if (!plain.startsWith(p, i)) return false
        const start = from[i] as number
        const end = to[i + p.length - 1] as number
        const before = text.slice(0, start).slice(-1)
        const after = text.slice(end, end + 1)
        if (LATIN.test(p[0] as string) && before !== "" && WORD_CHAR.test(before) && LATIN.test(plainOf(before)))
          return false
        const last = p[p.length - 1] as string
        if (LATIN.test(last) && after !== "" && WORD_CHAR.test(after) && LATIN.test(plainOf(after))) return false
        return true
      })
      if (hit === undefined) {
        i++
        continue
      }
      spots.push({ start: from[i] as number, end: to[i + hit.length - 1] as number, term: byPlain.get(hit) as Term })
      i += hit.length
    }
    return spots
  }
}
