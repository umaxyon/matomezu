// 物の画面に出す名前を読むフック（引き方は labels.ts）
import { useMemo } from "react"
import type { Anchor } from "../../../core/annotation"
import { NO_PAGE } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { useCoreCatalog, usePage } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { anchorKey } from "../utils/anchors"
import { useOpenedPages } from "../utils/useOpenedPages"
import { anchorLabel } from "./labels"

// 描いている場所のステージで開いている物（ブックか、ブックの外のページ）の結び付く物の、画面に出す名前（種類の名前は今の言葉で。そこに無ければ id）。
// スパンは、ページ page（無ければ描いているページ）の字
export function useAnchorName(anchor: Anchor, page?: string): string {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const pages = useOpenedPages()
  const here = usePage()
  const on = page ?? (here === NO_PAGE ? undefined : here.id)
  return useMemo(() => {
    const label = anchorLabel(catalog, pages, anchor, on)
    return !label ? anchorKey(anchor) : "text" in label ? label.text : t(label.title as Parameters<typeof t>[0])
  }, [catalog, pages, anchor, on, t])
}
