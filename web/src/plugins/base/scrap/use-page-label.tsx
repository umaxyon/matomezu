import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { kit } from "../kit"
import { useReadNaming } from "../library/hooks"
import { pageLabelOf } from "./page-place"

// ページ page を「ブック名 › ページ名」と呼ぶ名前（開けなければ No Data）。スクラップトレイのサムネイルとスクラップルックの題
export function usePageLabel(page: string | null): string {
  const t = useMessages(kit)
  const naming = useReadNaming()
  return useMatomezuState(s => (page === null ? undefined : pageLabelOf(s, page, naming())) ?? t("No Data"))
}
