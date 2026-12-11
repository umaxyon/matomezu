// ディレクトリ構成図のビューの 1 行（Row）: 開け閉めの印・選んだ印・動かしている印・中へ落とす枠・検索の当たりと、アンカーを付けた行の中身（RowFace。印刷の DirSheet も描く）

import type { MouseEvent, PointerEvent } from "react"
import { useMessages } from "../../../../plugin-api/ui"
import { RichText, type SearchLit, useAnchorRef } from "../../../base/ui"
import { kit } from "../kit"
import { ICON, type LaidRow, nameLeft } from "../layout"
import { NodeIcon } from "../node-icon"
import styles from "./DirView.module.css"

export function Row({
  row: r,
  toggle,
  selected,
  dragged,
  dropInto,
  found,
  onPointerDown,
  onDoubleClick,
  onContextMenu,
}: {
  row: LaidRow
  toggle: { enabled: boolean; run: (args: { folder: string }) => void }
  selected: boolean
  dragged: boolean
  dropInto: boolean
  found: SearchLit // 検索の当たりの光り方
  onPointerDown: (e: PointerEvent<HTMLDivElement>) => void
  onDoubleClick: () => void
  onContextMenu: (e: MouseEvent<HTMLDivElement>) => void
}) {
  const t = useMessages(kit)
  const anchor = useAnchorRef() // 行にアンカーを付ける（そばにスタンドを立てられる）
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: 行はポインタで選び・書き始め、キーの操作はコマンドが受ける */}
      <div
        ref={anchor(r.id)}
        className={styles.row}
        data-node={r.id}
        data-kind={r.kind}
        data-selected={selected}
        data-dragging={dragged}
        data-drop={dropInto}
        data-search={found}
        style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
      >
        <RowFace row={r} />
      </div>
      {r.toggle && r.hasKids && (
        <button
          type="button"
          className={styles.toggle}
          data-toggle={r.id}
          aria-label={t(r.closed ? "Open" : "Close")}
          aria-expanded={!r.closed}
          disabled={!toggle.enabled}
          tabIndex={-1} // 押しても焦点を取らない（矢印のキーは行を選ぶ・開け閉めするコマンドが受ける）
          style={{ left: r.toggle.x, top: r.toggle.y }}
          onMouseDown={e => e.preventDefault()} // 押しても焦点を取らない
          onPointerDown={e => e.stopPropagation()}
          onClick={() => toggle.run({ folder: r.id })}
        >
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <path d={r.closed ? "M3 1.5L7 5L3 8.5" : "M1.5 3L5 7L8.5 3"} />
          </svg>
        </button>
      )}
    </>
  )
}

// 行の中身: アイコンと、その右の名前
export function RowFace({ row: r }: { row: LaidRow }) {
  return (
    <>
      <span className={styles.icon} style={{ width: ICON, height: ICON }} data-icon={r.icon}>
        <NodeIcon kind={r.kind} {...(r.icon ? { icon: r.icon } : {})} open={!r.closed && r.hasKids} size={ICON} />
      </span>
      <span className={styles.name} style={{ left: nameLeft(0) }}>
        <RichText line={r.line} />
      </span>
    </>
  )
}
