// ［リリースノート］のボタン: プロジェクトのプロジェクト情報のブック（バックヤード project-info の、プロジェクトを workKey にするブック）の、リリースノートのページをブックスクリーンで開く。
// リリースノートのページは最初の行を書いたときにできるので、まだ無ければ押せない
import { useEffect } from "react"
import { NO_BOOK, pagesOf } from "../../../plugin-api"
import { NO_BACKYARD_BOOK, useActions, useBackyardBook, useBookById, useMessages } from "../../../plugin-api/ui"
import { useShowBook } from "../../base/ui"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { PROJECT_INFO, RELEASE_NOTES_TYPE } from "./project-info"

export function ReleaseNotesButton({ project, className }: { project: string; className?: string }) {
  const t = useMessages(kit)
  const book = useBackyardBook(PROJECT_INFO.id, { subject: PROJECT.id, id: project })
  // 開いていないブックの中身は、描いている間だけ持つ（持たないとリリースノートのページが見えない）
  const { holdContents } = useActions()
  useEffect(() => (book === NO_BACKYARD_BOOK ? undefined : holdContents([book])), [book, holdContents])
  const shown = useBookById(book)
  const shower = useShowBook()
  const page = shown === NO_BOOK ? undefined : pagesOf(shown).find(p => p.type === RELEASE_NOTES_TYPE)?.id
  return (
    <button
      type="button"
      className={className}
      disabled={book === NO_BACKYARD_BOOK || page === undefined}
      onClick={() => book !== NO_BACKYARD_BOOK && page !== undefined && shower.full(book, page)}
    >
      {t("Release notes")}
    </button>
  )
}
