// 用語集のページの行を書く関数: 用語の行を足す・直す・消す、使わない言葉の一覧を替える。利用者が直に書くアクション（actions.ts）と、用語提案の採用（proposal-actions.ts）が共に使う
import { type Declined, type ItemPage, idInText } from "../../plugin-api"
import { contentIdMaker } from "../base"
import { type Banned, bannedOf, NO_CATEGORY, type Term, termsOf, withBanned, withTerms } from "./glossary"
import { kit } from "./kit"

type Written = { page: ItemPage; id: string }

export const noTerm = (id: string): Declined => ({
  declined: `there is no term ${idInText(id)} in the glossary`,
  message: kit.message("The term is gone"),
})

// 用語集のページ page に用語の行を書いたページと、その行の id（id の行を直す。無ければ末尾に足す）。同じ用語の行がほかに在れば断る
export function termWritten(
  page: ItemPage,
  row: { id?: string | undefined; term: string; meaning: string; category: string },
  newId: () => string,
): Written | Declined {
  const terms = termsOf(page)
  if (row.id !== undefined && !terms.some(t => t.id === row.id)) return noTerm(row.id)
  if (terms.some(t => t.id !== row.id && t.term === row.term))
    return {
      declined: `the glossary already has the term ${row.term}`,
      message: kit.message("The same term is already there"),
    }
  const id = row.id ?? contentIdMaker(page, newId)()
  const next: Term = { id, term: row.term, meaning: row.meaning, category: row.category || NO_CATEGORY }
  return {
    page: withTerms(page, row.id === undefined ? [...terms, next] : terms.map(t => (t.id === id ? next : t))),
    id,
  }
}

// 用語集のページ page から id の用語の行を消したページ
export function termRemoved(page: ItemPage, id: string): Written | Declined {
  const terms = termsOf(page)
  if (!terms.some(t => t.id === id)) return noTerm(id)
  return {
    page: withTerms(
      page,
      terms.filter(t => t.id !== id),
    ),
    id,
  }
}

// 用語集のページ page の使わない言葉を一覧 rows に替えたページ（id の有る物は今ある物、無い物は足す物）。同じ語が 2 つか、一覧に無い id が在れば断る
export function bannedWritten(
  page: ItemPage,
  rows: readonly { id?: string | undefined; word: string; instead: string }[],
  newId: () => string,
): { page: ItemPage } | Declined {
  const known = new Set(bannedOf(page).map(b => b.id))
  const unknown = rows.find(b => b.id !== undefined && !known.has(b.id))
  if (unknown?.id !== undefined)
    return { declined: `there is no word not to use ${idInText(unknown.id)} in the glossary` }
  const words = rows.map(b => b.word)
  const twice = words.find((w, i) => words.indexOf(w) !== i)
  if (twice !== undefined)
    return {
      declined: `the word not to use ${twice} is there twice`,
      message: kit.message("The same word is already there"),
    }
  const id = contentIdMaker(page, newId)
  const banned: Banned[] = rows.map(b => ({ id: b.id ?? id(), word: b.word, instead: b.instead }))
  return { page: withBanned(page, banned) }
}
