// 映す行の一覧: システムフォルダの中身の代わりに出すビュー（defineSystemFolderView）が、そのシステムフォルダの映す行を、書庫の検索の結果と同じ一覧で描く部品。
// 書庫のエントリを指す行は、その物の名前・絵・置き場所で描き、押すとツリーでその物へ移り（ゴミ箱の中の物も）、2 回押す・Enter で開く。
// 行の右に置く物は、持ち主が end で渡す。押す・開く・右クリックの扱いは、ビューを置いた書庫の画面のもの（LIBRARY_ROW_HANDLERS）
import { createContext, type MouseEvent, type ReactNode, useContext, useState } from "react"
import { FoundRowList } from "./FoundRowList"
import { outsideRow, useLibraryRows, useNameOf } from "./hooks"
import styles from "./LibraryView.module.css"
import type { LibraryRow } from "./library-rows"
import type { FoundRow } from "./search"
import { type Arrival, type ListedRow, type ShownListRow, shownListRowsOf } from "./shown-list-rows"
import { tabStopOf } from "./tree"

export type { ShownListRow } from "./shown-list-rows"

// 書庫の画面が、中身の代わりに出すビューに渡す、行の扱い（ツリーで今いる行・ツリーでその行へ移る・開く・右クリックのメニュー）
export interface LibraryRowHandlers {
  current: string
  reveal(arrival: Arrival): void
  open(row: Pick<LibraryRow, "id">): void
  menu(e: MouseEvent, row: FoundRow): void // フォルダの木でその行へ移り、その物の右クリックのメニューを出す
}
const NO_HANDLERS: LibraryRowHandlers = { current: "", reveal: () => {}, open: () => {}, menu: () => {} }
export const LIBRARY_ROW_HANDLERS = createContext<LibraryRowHandlers>(NO_HANDLERS)

export function ShownRowsList({
  folder,
  label,
  end,
}: {
  folder: string // システムフォルダの印
  label: string
  end?(row: ShownListRow): ReactNode
}) {
  const { current, reveal, open, menu } = useContext(LIBRARY_ROW_HANDLERS)
  const [picked, setPicked] = useState<string>()
  const nameOf = useNameOf()
  const rows = useLibraryRows(`shown-list:${folder}`, (s, naming, shown) => shownListRowsOf(s, folder, naming, shown))
  return (
    // 何も無い所を押すと、選んでいる行が外れる（検索の結果と同じ）
    // biome-ignore lint/a11y/useKeyWithClickEvents: 何も無い所を押して選択を外すのはポインタの操作
    // biome-ignore lint/a11y/noStaticElementInteractions: 同じ。キーでは行の間を動く
    <div
      className={styles.listFrame}
      onClick={e => {
        if (outsideRow(e.target)) setPicked(undefined)
      }}
    >
      <FoundRowList
        rows={rows}
        label={label}
        tabbable={tabStopOf(
          rows.map(r => r.id),
          current,
        )}
        picked={picked}
        onPick={row => {
          setPicked(row.id)
          reveal(row.arrival)
        }}
        onOpen={row => open(row)}
        placeOf={row => row.path.map(nameOf).join(" › ")}
        onMenu={(e, row) => {
          setPicked(row.id)
          if (row.kind !== "shownRow") menu(e, row)
          else e.preventDefault()
        }}
        {...(end ? { end: (row: ListedRow) => end({ id: row.id, shownRow: row.shownRow }) } : {})}
      />
    </div>
  )
}
