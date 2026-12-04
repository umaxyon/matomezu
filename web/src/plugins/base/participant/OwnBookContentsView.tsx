// ワークルーム room 自身のワーカーブックが消えるときに消える物の 1 行（ワークルームを消す・引き継がずに入り直す確かめに出す）:
// タイプが名乗った名前ごとのレコードの数（「消えるノートの行: 3」）と、ほかのページの数。消える物が無ければ出さない
import { useShallow } from "zustand/react/shallow"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { useCoreCatalog } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { ownBookContentsFlatOf, ownBookContentsFrom } from "./workdesks"

export function OwnBookContentsView({ room, className }: { room: string; className?: string }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const contents = ownBookContentsFrom(useMatomezuState(useShallow(s => ownBookContentsFlatOf(catalog, s, room))))
  if (contents === undefined) return null
  const parts = [
    ...contents.lines.map(l => t("{name} to be removed: {n}", { name: { message: l.name }, n: l.count })),
    t("Pages to be removed: {n}", { n: contents.pages }),
  ]
  return <p className={className}>{parts.join(t("Removed counts separator"))}</p>
}
