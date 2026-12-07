// 字面の照らし: 提案の語を、用語集の用語・使わない言葉・まだ決まっていないほかの提案の語と照らし、同じ・含む・含まれる物を字面の当たりにする（含むと含まれるは、短い側が 2 字以上のときだけ）。
// 提案の意味の文に使わない言葉が出ても字面の当たり（1 字の語でも）。照らす前に、全角と半角・大文字と小文字をそろえ、空白を外す
import { z } from "zod"
import type { Banned, Term } from "./glossary"

// 当たった物の在る所: 用語集の用語・使わない言葉・決まっていない提案の語・提案の意味の文に出た使わない言葉
const HIT_PLACES = ["term", "banned", "proposed", "meaning"] as const
// 当たり方: 同じ・提案の語が当たった語を含む・提案の語が当たった語に含まれる（meaning はいつも contains）
const HIT_WAYS = ["same", "contains", "within"] as const

export const HitSchema = z.strictObject({
  in: z.enum(HIT_PLACES),
  how: z.enum(HIT_WAYS),
  word: z.string(),
  note: z.string().describe("The meaning of the term, or what to say instead of the word; empty for proposed"),
  category: z.string().optional(), // 用語の分類（用語だけ）
  from: z.string().optional(), // 出したワークルームの名前（決まっていない提案だけ）
})
export type Hit = z.output<typeof HitSchema>

// 提案 1 語に控える字面の当たりの数の上限（同じ語の物から控える）
export const HITS_MAX = 20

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

// 提案 wanted の字面の当たり（同じ語が先）を上限まで控えた物と、控えなかった数 more
export function hitsOf(wanted: Wanted, known: Known): { hits: Hit[]; more: number } {
  const of = (word: string, rest: Omit<Hit, "how" | "word">): Hit[] => {
    const how = wayOf(wanted.word, word)
    return how ? [{ how, word, ...rest }] : []
  }
  const meaning = plainWord(wanted.meaning)
  const hits = [
    ...(wanted.fresh
      ? [
          ...known.terms
            .filter(t => t.id !== wanted.row)
            .flatMap(t => of(t.term, { in: "term", note: t.meaning, category: t.category })),
          ...known.banned.flatMap(b => of(b.word, { in: "banned", note: b.instead })),
        ]
      : []),
    ...known.proposed.flatMap(p => of(p.word, { in: "proposed", note: "", from: p.from })),
    ...known.banned
      .filter(b => plainWord(b.word) !== "" && meaning.includes(plainWord(b.word)))
      .map((b): Hit => ({ in: "meaning", how: "contains", word: b.word, note: b.instead })),
  ].sort((a, b) => Number(b.how === "same") - Number(a.how === "same"))
  return { hits: hits.slice(0, HITS_MAX), more: Math.max(0, hits.length - HITS_MAX) }
}
