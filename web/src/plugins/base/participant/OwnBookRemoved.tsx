// ワークルーム room 自身のワーカーブックが消えるときに消える物の 1 行（ワークルームを消す・引き継がずに入り直す確かめに出す）:
// タイプが名乗った名前ごとのレコードの数（「消えるノートの行: 3」）と、ほかのページの数。消える物が無ければ出さない
import { useShallow } from "zustand/react/shallow"
import type { MessageKey } from "../../../core/catalog"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { useCoreCatalog } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { ownBookContentsOf } from "./workdesks"

export function OwnBookRemoved({ room, className }: { room: string; className?: string }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  // 名前と数を交互に並べた、比べやすい平らな並び（最後はページの数）
  const flat = useMatomezuState(
    useShallow(s => {
      const c = ownBookContentsOf(catalog, s, room)
      return [...c.lines.flatMap(l => [l.name, l.count]), c.pages]
    }),
  )
  const pages = flat[flat.length - 1] as number
  const parts: string[] = []
  let any = pages > 0
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const n = flat[i + 1] as number
    if (n > 0) any = true
    parts.push(t("{name} to be removed: {n}", { name: { message: flat[i] as MessageKey }, n }))
  }
  if (!any) return null
  parts.push(t("Pages to be removed: {n}", { n: pages }))
  return <p className={className}>{parts.join(t("Removed counts separator"))}</p>
}
