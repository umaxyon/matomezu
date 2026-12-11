// 字面の照らし: 提案の語を、用語集の用語・使わない言葉・まだ決まっていないほかの提案の語と照らし、同じ・含む・含まれる物を字面の当たりにする（含むと含まれるは、短い側が 2 字以上のときだけ）。
// 提案の意味の文に使わない言葉が出ても字面の当たり（1 字の語でも）。照らす前に、全角と半角・大文字と小文字をそろえ、空白を外す
import type { Banned, Term } from "./glossary"

// 字面の当たり 1 つ
export interface Hit {
  in: "term" | "banned" | "proposed" | "meaning" // 当たった物の在る所: 用語集の用語・使わない言葉・決まっていない提案の語・提案の意味の文に出た使わない言葉
  how: "same" | "contains" | "within" // 当たり方: 同じ・提案の語が当たった語を含む・提案の語が当たった語に含まれる（meaning はいつも contains）
  word: string
  note: string // 用語の意味か、使わない言葉の代わりの案内（決まっていない提案は空）
  category?: string // 用語の分類（用語だけ）
  from?: string // 出したワークルームの名前（決まっていない提案だけ）
}

// 照らす形にそろえた文字
export const plainWord = (text: string): string => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, "")

// 語 word と other の当たり方（当たらなければ undefined）
export function wayOf(word: string, other: string): Hit["how"] | undefined {
  const [a, b] = [plainWord(word), plainWord(other)]
  if (a === "" || b === "") return undefined
  if (a === b) return "same"
  if (Math.min([...a].length, [...b].length) < 2) return undefined
  if (a.includes(b)) return "contains"
  return b.includes(a) ? "within" : undefined
}

// 照らす提案 1 語: 語 word、用語集と照らすか fresh（足す語・用語を変える直し・使わない言葉。名前の変わらない直しと外すは照らさない）、意味の文 meaning（無ければ空）、
// 直す行の id row（その行とは照らさない）
export interface Wanted {
  word: string
  fresh: boolean
  meaning: string
  row?: string
}

// 照らす相手: 用語集の用語と使わない言葉と、決まっていないほかの提案の語（from は出したワークルームの名前）
export interface Known {
  terms: readonly Term[]
  banned: readonly Banned[]
  proposed: readonly { word: string; from: string }[]
}

// 提案 wanted の字面の当たり（同じ語が先）。同じワークルームが出した同じ語は 1 つにする
export function hitsOf(wanted: Wanted, known: Known): Hit[] {
  const of = (word: string, rest: Omit<Hit, "how" | "word">): Hit[] => {
    const how = wayOf(wanted.word, word)
    return how ? [{ how, word, ...rest }] : []
  }
  const meaning = plainWord(wanted.meaning)
  const proposed = new Map(known.proposed.map(p => [JSON.stringify([p.word, p.from]), p]))
  return [
    ...(wanted.fresh
      ? [
          ...known.terms
            .filter(t => t.id !== wanted.row)
            .flatMap(t => of(t.term, { in: "term", note: t.meaning, category: t.category })),
          ...known.banned.flatMap(b => of(b.word, { in: "banned", note: b.instead })),
        ]
      : []),
    ...[...proposed.values()].flatMap(p => of(p.word, { in: "proposed", note: "", from: p.from })),
    ...known.banned
      .filter(b => plainWord(b.word) !== "" && meaning.includes(plainWord(b.word)))
      .map((b): Hit => ({ in: "meaning", how: "contains", word: b.word, note: b.instead })),
  ].sort((a, b) => Number(b.how === "same") - Number(a.how === "same"))
}
