// 書庫の画面のフォルダの木と、その下の、読めない物のフォルダを開くボタン
import { HOME_ID, UNREADABLE_ID } from "../../../core/folders"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { useUserSetting } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { useAnchorsScroll } from "../stand/anchor-context"
import { LIBRARY_TREE_AROUND_SCOPE } from "./keys"
import { type Handlers, TreeNode } from "./LibraryTreeRow"
import styles from "./LibraryView.module.css"
import { SHOW_UNREADABLE_FOLDER } from "./show-unreadable"
import type { LibraryShown } from "./shown-rows"
import { tabStopOf, topRowsOf, treeRowsOf } from "./tree"

// current: ツリーで今いる行。unfolded: 中を出しているフォルダ。libraryShown: フォルダの下に映す物。handlers: 行の扱い（Tab で止まる行は、ここで決める）
export function LibraryTree({
  current,
  unfolded,
  libraryShown,
  handlers,
}: {
  current: string
  unfolded: readonly string[]
  libraryShown: LibraryShown
  handlers: Omit<Handlers, "tabbable">
}) {
  const t = useMessages(kit)
  // フォルダの木と中身の並びはそれぞれスクロールするので、画面区画を名乗る（鳥ツールで囲んだ所が行と一緒に動く）
  const treeRegion = useAnchorsScroll(kit.name("library-tree"))
  const unreadableShown = useUserSetting(SHOW_UNREADABLE_FOLDER.id) === true
  // 読めない物のフォルダの直下の物の数（在る間は、設定がオフでも、ツリーの下に出して開けるようにする）
  const unreadableCount = useMatomezuState(s => s.unreadableFolder.length)
  // Tab で止まる行: 今いる行（出ていなければ書庫ホーム）
  const treeStop = useMatomezuState(
    st =>
      tabStopOf(
        treeRowsOf(st.folders, unfolded, unreadableShown, libraryShown).map(r => r.id),
        current,
        HOME_ID,
      ) ?? HOME_ID,
  )
  const rowHandlers: Handlers = { ...handlers, tabbable: treeStop }
  return (
    <>
      {/* 行の外（余白）を押したら、ここが焦点を受ける（矢印だけが効く） */}
      <nav
        ref={treeRegion}
        className={styles.tree}
        aria-label={t("Folders")}
        data-key-scope={LIBRARY_TREE_AROUND_SCOPE}
        tabIndex={-1}
      >
        <ul className={styles.rows}>
          {topRowsOf(unreadableShown, libraryShown).map(top => (
            <TreeNode key={top.id} row={top} holder={top.id} depth={0} handlers={rowHandlers} />
          ))}
        </ul>
      </nav>
      {unreadableCount > 0 && (
        <button type="button" className={styles.unreadableNotice} onClick={() => handlers.enter(UNREADABLE_ID)}>
          {t("⚠ Unreadable: {count}", { count: unreadableCount })}
        </button>
      )}
    </>
  )
}
