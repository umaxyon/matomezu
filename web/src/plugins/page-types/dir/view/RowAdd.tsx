// ディレクトリ構成図のビューの、選んでいる行の右の＋（フォルダとファイル）と、中に足す種類を選ぶ枠（KIND_PICK の間）

import { useRef } from "react"
import { type useCommand, useMessages } from "../../../../plugin-api/ui"
import { FolderIcon, Tip } from "../../../base/ui"
import { FILE_ADD, FOLDER_ADD } from "../commands"
import { kit } from "../kit"
import { ICON, type LaidRow } from "../layout"
import { FileIcon } from "../node-icons"
import styles from "./DirView.module.css"

// 選んでいる行の右の＋（フォルダとファイル。押すとコマンド folder-add・file-add）
export function Pluses({
  at,
  addFolder,
  addFile,
}: {
  at: LaidRow
  addFolder: ReturnType<typeof useCommand<typeof FOLDER_ADD.id>>
  addFile: ReturnType<typeof useCommand<typeof FILE_ADD.id>>
}) {
  const t = useMessages(kit)
  return (
    <div className={styles.pluses} style={{ left: at.x + at.w + PLUS_GAP, top: at.y + at.h / 2 }}>
      {[
        { command: addFolder, id: FOLDER_ADD.id, kind: "folder", label: "Add folder", icon: FOLDER_ICON },
        { command: addFile, id: FILE_ADD.id, kind: "file", label: "Add file", icon: FILE_ICON },
      ].map(p =>
        p.command.shown ? (
          <Tip key={p.label} text={t(p.label as "Add folder" | "Add file")} command={p.id}>
            <button
              type="button"
              className={styles.plus}
              data-kind={p.kind}
              aria-label={t(p.label as "Add folder" | "Add file")}
              disabled={!p.command.enabled}
              onPointerDown={e => e.stopPropagation()}
              onClick={() => p.command.run()}
            >
              <span className={styles.plusIcon}>{p.icon}</span>
              <svg className={styles.plusMark} viewBox="0 0 10 10" aria-hidden="true">
                <path d="M5 1V9M1 5H9" />
              </svg>
            </button>
          </Tip>
        ) : null,
      )}
    </div>
  )
}

// 中に足す種類を選ぶ枠: フォルダとファイルを縦に並べ、初めはフォルダに焦点を置く。↑・↓ で焦点を動かし、押すと（焦点のあるボタンの Enter・Space も）onPick、Escape か枠の外へ焦点が移ると onCancel
export function KindPicker({
  at,
  onPick,
  onCancel,
}: {
  at: { x: number; y: number }
  onPick: (kind: "folder" | "file") => void
  onCancel: () => void
}) {
  const t = useMessages(kit)
  const ref = useRef<HTMLDivElement>(null)
  const buttons = () => [...(ref.current?.querySelectorAll("button") ?? [])]
  return (
    <div
      ref={ref}
      className={styles.picker}
      role="menu"
      aria-label={t("Add inside")}
      style={{ left: at.x, top: at.y }}
      onPointerDown={e => e.stopPropagation()}
      onBlur={e => {
        if (!ref.current?.contains(e.relatedTarget as Node | null)) onCancel()
      }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        const all = buttons()
        const i = all.indexOf(document.activeElement as HTMLButtonElement)
        if (e.key === "ArrowDown" || e.key === "ArrowUp")
          all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus()
        else if (e.key === "Escape") onCancel()
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {(["folder", "file"] as const).map((kind, i) => (
        <button
          key={kind}
          type="button"
          role="menuitem"
          className={styles.pick}
          data-kind={kind}
          aria-label={t(kind === "folder" ? "Folder" : "File")}
          title={t(kind === "folder" ? "Folder" : "File")}
          // biome-ignore lint/a11y/noAutofocus: Tab で開いたら、すぐに ↑・↓ で選べる
          autoFocus={i === 0}
          onClick={() => onPick(kind)}
        >
          {kind === "folder" ? FOLDER_ICON : FILE_ICON}
        </button>
      ))}
    </div>
  )
}

// 選んでいる行の右と＋の間
export const PLUS_GAP = 2

// 足す種類を選ぶボタンの絵（フォルダとファイルの既定の絵）
const FOLDER_ICON = <FolderIcon size={ICON} />
const FILE_ICON = <FileIcon size={ICON} />
