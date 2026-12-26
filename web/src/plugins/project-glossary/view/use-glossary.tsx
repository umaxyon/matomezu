// プロジェクトの用語集のページを、ブックを開いていない窓でも読むフックと、確認待ちの数・スクリーン「用語提案」を開く・エクスポート
import { useEffect } from "react"
import { NO_BOOK, NO_RECORD, pagesOf } from "../../../plugin-api"
import {
  NO_BACKYARD_BOOK,
  useActions,
  useBackyardBook,
  useBookById,
  useMessages,
  useRecord,
  useRecords,
  useScreens,
} from "../../../plugin-api/ui"
import { safeFileName, useDownloadText } from "../../base/ui"
import { bannedOf, isGlossaryPage, PROJECT_INFO_BACKYARD, PROJECT_SUBJECT, termsOf } from "../glossary"
import { glossaryMd } from "../glossary-md"
import { kit } from "../kit"
import { TERM_PROPOSAL, waitingItems } from "../proposal"
import { TERM_PROPOSALS_SCREEN } from "../screen"

// プロジェクト project の用語集のページと、それの入ったプロジェクト情報のブック（中身が届くまでと、無いか隠れていれば page は undefined）。
// 描いている間、ブックの中身を持つ
export function useGlossaryPageOf(project: string): {
  book: string | undefined
  page: (Readonly<Record<string, unknown>> & { id: string }) | undefined
} {
  const book = useBackyardBook(PROJECT_INFO_BACKYARD, { subject: PROJECT_SUBJECT, id: project })
  const { holdContents } = useActions()
  useEffect(() => (book === NO_BACKYARD_BOOK ? undefined : holdContents([book])), [book, holdContents])
  const shown = useBookById(book)
  return {
    book: book === NO_BACKYARD_BOOK ? undefined : book,
    page:
      shown === NO_BOOK
        ? undefined
        : (pagesOf(shown).find(isGlossaryPage) as (Readonly<Record<string, unknown>> & { id: string }) | undefined),
  }
}

// プロジェクト project の用語集のページ（中身が届くまでと、無いか隠れていれば undefined）
export const useGlossaryOf = (project: string) => useGlossaryPageOf(project).page

// プロジェクト project の確認待ちの用語提案の語の数
export const useWaitingCount = (project: string): number =>
  waitingItems(useRecords(TERM_PROPOSAL.id, { where: [{ key: "project", eq: project }] })).length

// プロジェクト project のスクリーン「用語提案」を開く関数（用語集の「確認待ち N →」と、用語提案郵便の［開く］が使う）
export function useOpenProposals(): (project: string) => void {
  const { open } = useScreens()
  return project => open(TERM_PROPOSALS_SCREEN, { project })
}

// 用語集のページ page（プロジェクト project の）を md にして「<プロジェクトの名前>-用語集.md」でダウンロードする関数（Windows で使えない字は _ に替える。プロジェクトが読めなければ「用語集.md」）
export function useExportGlossary(project: string, page: Readonly<Record<string, unknown>> | undefined): () => void {
  const t = useMessages(kit)
  const download = useDownloadText()
  const record = useRecord(PROJECT_SUBJECT, project)
  // プロジェクトが読めなければ、名前を付けない
  const name = record === NO_RECORD ? undefined : safeFileName(record.name)
  return () => {
    if (!page) return
    const words = {
      head: `# ${record === NO_RECORD ? t("Project glossary") : t("{project} glossary", { project: record.name })}\n`,
      noCategory: t("No category"),
      term: t("Term"),
      meaning: t("Meaning"),
      banned: t("Words not to use"),
      withInstead: (word: string, instead: string) => t("{word} ({instead})", { word, instead }),
      separator: t("List separator"),
    }
    download(
      name === undefined ? t("glossary file") : t("{project} glossary file", { project: name }),
      glossaryMd({ terms: termsOf(page), banned: bannedOf(page) }, words),
    )
  }
}
