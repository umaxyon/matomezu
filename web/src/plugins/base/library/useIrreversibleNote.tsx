// 消す前の確かめに、戻せない物（クエスチョン）も消えると添える 1 行
import { useMessages } from "../../../ui/i18n"
import { useCatalog, useReadState } from "../../../ui/store-context"
import { kit } from "../kit"
import { holdsIrreversible } from "./irreversible"

// 物 id（無ければ undefined）を消すと戻せない物も消えるなら、そう添える 1 行（無ければ undefined）。開いた時の表で決める
export function useIrreversibleNote(id: string | undefined): string | undefined {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const read = useReadState()
  if (id === undefined) return undefined
  const s = read()
  return holdsIrreversible(catalog, { pages: s.pages, folders: s.folders }, id)
    ? t("The question is deleted with its answers and cannot be undone")
    : undefined
}
