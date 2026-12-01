// 消す前の確かめに、戻せないタイプのページも消えて元に戻せないと添える 1 行
import { useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { useCatalog, useReadState } from "../../../ui/store-context"
import { kit } from "../kit"
import { holdsIrreversible } from "./irreversible"

// 物 id（無ければ undefined）を消すと戻せないタイプのページも消えるなら、元に戻せないと添える 1 行（無ければ undefined）。開いた時の表で決める
export function useIrreversibleNote(id: string | undefined): string | undefined {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const read = useReadState()
  const [holds] = useState(() => {
    if (id === undefined) return false
    const s = read()
    return holdsIrreversible(catalog, { pages: s.pages, folders: s.folders }, id)
  })
  return holds ? t("The question is deleted with its answers and cannot be undone") : undefined
}
