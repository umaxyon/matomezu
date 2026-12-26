// プロジェクト用語集の md: 頭の文、分類ごとの表（列は用語・意味）、使わない言葉の一覧（語（代わりの案内）をつなぐ）。
// 画面のエクスポートと、開発の用語集の書き出し（scripts/glossary-export.ts）が同じ形で作る。見出しの語は呼ぶ側が渡す
import type { Banned, Term } from "./glossary"

// md に書く見出しと使わない言葉の書式
export interface GlossaryMdWords {
  head: string // 頭の文（見出しの行を含む。末尾に改行）
  noCategory: string // 分類の無い語の節の見出し
  term: string // 表の用語の列の見出し
  meaning: string // 表の意味の列の見出し
  banned: string // 使わない言葉の節の見出し
  withInstead: (word: string, instead: string) => string
  separator: string
}

const line = (text: string) => text.trim().replace(/\s*\n\s*/g, " ")
const cell = (text: string) => line(text).replaceAll("|", "\\|")

// 用語と使わない言葉の md。分類は初めの語の順に節にし、分類の無い語は words.noCategory の節に置く
export function glossaryMd(
  g: {
    terms: readonly Pick<Term, "term" | "meaning" | "category">[]
    banned: readonly Pick<Banned, "word" | "instead">[]
  },
  words: GlossaryMdWords,
): string {
  const sections = new Map<string, string[]>()
  for (const t of g.terms) {
    const name = line(t.category) || words.noCategory
    sections.set(name, [...(sections.get(name) ?? []), `| ${cell(t.term)} | ${cell(t.meaning)} |`])
  }
  const tables = [...sections].map(([name, rows]) =>
    [`## ${name}`, "", `| ${words.term} | ${words.meaning} |`, "|---|---|", ...rows, ""].join("\n"),
  )
  const banned = g.banned
    .map(b => {
      const word = line(b.word)
      const instead = line(b.instead)
      return instead ? words.withInstead(word, instead) : word
    })
    .join(words.separator)
  return [words.head, ...tables, `## ${words.banned}\n\n${banned}\n`].join("\n")
}
