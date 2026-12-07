// プロジェクトの用語集のページを、ブックを開いていない窓でも読むフック
import { useEffect } from "react"
import { NO_BOOK, pagesOf } from "../../../../plugin-api"
import { NO_BACKYARD_BOOK, useActions, useBackyardBook, useBookById } from "../../../../plugin-api/ui"
import { isGlossaryPage, PROJECT_INFO_BACKYARD, PROJECT_SUBJECT } from "../glossary"

// プロジェクト project の用語集のページ（中身が届くまでと、無ければ undefined）。描いている間、ブックの中身を持つ
export function useGlossaryOf(project: string): Readonly<Record<string, unknown>> | undefined {
  const book = useBackyardBook(PROJECT_INFO_BACKYARD, { subject: PROJECT_SUBJECT, id: project })
  const { holdContents } = useActions()
  useEffect(() => (book === NO_BACKYARD_BOOK ? undefined : holdContents([book])), [book, holdContents])
  const shown = useBookById(book)
  return shown === NO_BOOK
    ? undefined
    : (pagesOf(shown).find(isGlossaryPage) as Readonly<Record<string, unknown>> | undefined)
}
