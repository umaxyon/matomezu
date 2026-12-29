// 書庫の画面の幅が狭いときの、フォルダの木と中身のどちらを出すかと、作るボタンを出すか（広ければ両方出す）
import { type RefObject, useState } from "react"
import { HOME_ID } from "../../../core/folders"
import { useRevealable } from "../stand/revealable"
import { useSinglePane } from "../utils/useSinglePane"

// root: 画面の根の要素（幅を測る。このフックは、その要素を描くコンポーネントで呼ぶ）。opened・query・listed: 開いているフォルダと、探している言葉と、一覧を出したままのフォルダ
export function useLibraryPanes(
  root: RefObject<HTMLDivElement | null>,
  { opened, query, listed }: { opened: string; query: string | undefined; listed: string | undefined },
) {
  const [held, setHeld] = useState<"tree" | "contents" | "create">()
  const hold = useRevealable({
    hold: el => {
      if (el.closest("[data-folded]")) setHeld("create")
      else if (el.closest("[data-library-contents]")) setHeld("contents")
      else if (el.closest("[data-library-tree]")) setHeld("tree")
      return () => setHeld(undefined)
    },
  })
  const single = useSinglePane(root)
  const [contents, setContents] = useState(query !== undefined || opened !== HOME_ID)
  const [creating, setCreating] = useState(false)
  const showContents = held ? held !== "tree" : contents
  const showCreate = creating || held === "create"
  // 履歴やコマンドからフォルダを開いたときも中身を出す。木へ戻るだけなら選択を動かさない。
  const [lastPlace, setLastPlace] = useState({ opened, query, listed })
  if (opened !== lastPlace.opened || query !== lastPlace.query || listed !== lastPlace.listed) {
    setLastPlace({ opened, query, listed })
    // 木へ戻って検索語を消しただけなら、続けて入力できるよう木を残す。
    if (query !== undefined || opened !== lastPlace.opened || listed !== lastPlace.listed) setContents(true)
    setCreating(false)
  }
  return {
    single,
    showContents,
    showCreate,
    hold,
    openContents: () => setContents(true),
    backToTree: () => {
      setContents(false)
      setCreating(false)
    },
    toggleCreate: () => setCreating(!creating),
  }
}
