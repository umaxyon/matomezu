// ストーリーの地図の帯（taskboard のスロット story-map-footer）に置く［プロジェクト用語集］: そのプロジェクトの用語集のページをブックスクリーンで開く。
// 用語集が Off（隠しページ）なら出さない
import { useMessages } from "../../../../plugin-api/ui"
import { BarButton, useShowBook } from "../../../base/ui"
import { kit } from "../kit"
import { useGlossaryPageOf } from "./use-glossary"

export function StoryMapButton({ project }: { project: string }) {
  const t = useMessages(kit)
  const { book, page } = useGlossaryPageOf(project)
  const shower = useShowBook()
  if (book === undefined || page === undefined) return null
  return <BarButton onClick={() => shower.full(book, page.id)}>{t("Project glossary")}</BarButton>
}
