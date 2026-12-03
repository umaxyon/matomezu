// ［リリースノート］のボタン: プロジェクトのプロジェクト情報のブック（バックヤード project-info の、プロジェクトを workKey にするブック）をブックスクリーンで開く。
// ブックは最初の行を書いたときにできるので、まだ無ければ押せない
import { NO_BACKYARD_BOOK, useBackyardBook, useMessages } from "../../../plugin-api/ui"
import { useShowBook } from "../../base/ui"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { PROJECT_INFO } from "./project-info"

export function ReleaseNotesButton({ project, className }: { project: string; className?: string }) {
  const t = useMessages(kit)
  const book = useBackyardBook(PROJECT_INFO.id, { subject: PROJECT.id, id: project })
  const shower = useShowBook()
  return (
    <button
      type="button"
      className={className}
      disabled={book === NO_BACKYARD_BOOK}
      onClick={() => book !== NO_BACKYARD_BOOK && shower.full(book)}
    >
      {t("Release notes")}
    </button>
  )
}
