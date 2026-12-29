// 書庫の画面: 左にツリー（一番上に並ぶ行は topRowsOf）、右にパンくずと、開いているフォルダの中身。
// 1 回押すと選び（ツリーのフォルダ・ブック・バインダは、中身の一覧にその中身を出す）、2 回押すと開く（フォルダは中へ入り、ブックとその中のページ・バインダは窓に出す）。
// ブックスクリーンに開く行（ページの在るブック・ワーカーブックと、ブックの中のページ）は、1 回押すと選んで「開く／分割で開く」を出し、2 回押すと全画面で開く（「画面を分割」で出した書庫のスクリーンでは出さない）。
// ゴミ箱は、ツリーでは中を出さず、中身の一覧に捨てた物の一覧を出す（TrashView.tsx）。読めない物は、選べるだけ。開いているフォルダは画面の場所に入り、選んでいる行は入らない（state.ts）
import { type CSSProperties, useMemo, useRef } from "react"
import { useShallow } from "zustand/react/shallow"
import { namingOf } from "../../../core/entry-titles"
import { systemFolderOf } from "../../../core/folders-tree"
import { useCommand } from "../../../ui/commands"
import { useContextMenu } from "../../../ui/context-menu"
import { useMessages } from "../../../ui/i18n"
import { usePluginState, useResetPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { NO_KIND } from "../../../ui/Slot"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { ActionButton } from "../dialog-host/FormParts"
import { useSampleLookPrepare } from "../examples/hooks"
import { kit } from "../kit"
import { useScreenRootRegionRef } from "../stand/anchor-context"
import { joinRefs } from "../utils/join-refs"
import { SplitHandle } from "../utils/SplitHandle"
import { ChooseBand } from "./ChooseBand"
import { LIBRARY_ENTRY_CONTEXT, LIBRARY_REFERENCE_CONTEXT } from "./commands"
import { FolderContents } from "./FolderContents"
import { FoundView } from "./FoundView"
import { useLibraryFileDrop } from "./file-drop"
import { useSystemFolderShown } from "./folder-view"
import { useChoosing, useKeepFocusIn, useLibraryShown, useNameOf, useRowsIn } from "./hooks"
import { LIBRARY_SCOPE } from "./keys"
import { LibraryPath } from "./LibraryPath"
import { LibrarySearch } from "./LibrarySearch"
import { LibraryTools } from "./LibraryTools"
import { LibraryTree } from "./LibraryTree"
import type { Handlers } from "./LibraryTreeRow"
import styles from "./LibraryView.module.css"
import { holdsRows, NO_TITLE } from "./library-rows"
import { MoveClashConfirm } from "./MoveClashConfirm"
import { LIBRARY_ENTRY_OPEN } from "./open-commands"
import { folderTitleOf } from "./open-target"
import { SettingsClearConfirm } from "./SettingsClearConfirm"
import type { LibraryRowHandlers } from "./ShownRowsList"
import { LIBRARY_SCREEN } from "./screen"
import { LIBRARY_TREE_WIDTH } from "./state"
import { openedShownOf, pathTo, treeCurrentOf } from "./tree"
import { CONTENT_MIN_WIDTH, TREE_MIN_WIDTH, treeWidthAt } from "./tree-width"
import { useFollowOpened } from "./useFollowOpened"
import { useLibraryArrival } from "./useLibraryArrival"
import { useLibraryDrag } from "./useLibraryDrag"
import { useLibraryPanes } from "./useLibraryPanes"
import { useRowFocus } from "./useRowFocus"

// className: 置く側が足す見た目（置き場所の余白に合わせた広げ方など）
export function LibraryView({ className }: { className?: string } = {}) {
  // 根の要素: 焦点のある行が消えたとき、ここへ焦点を置き直す（書庫のキーが効き続けるように）
  const root = useRef<HTMLDivElement>(null)
  useKeepFocusIn(root)
  const t = useMessages(kit)
  const nameOf = useNameOf()
  const openEntry = useCommand(LIBRARY_ENTRY_OPEN.id).run
  const choosing = useChoosing()
  const libraryShown = useLibraryShown()
  const arrival = useLibraryArrival(libraryShown)
  const { opened, shownFolder, picked, query } = arrival
  const panes = useLibraryPanes(root, arrival)
  const { single, showContents, hold } = panes
  const openedShown = useMatomezuState(useShallow(s => openedShownOf(s.folders, shownFolder, libraryShown.desks)))
  const openedMark = useMatomezuState(s => systemFolderOf(s.folders[shownFolder]))
  const viewShown = useSystemFolderShown(openedMark ?? NO_KIND, openedShown)
  // 書庫の画面を名乗る（コントロールセンターの中に描いても、囲んだ所は書庫のスクリーンの物）。鳥レンジ表示対象は開いているフォルダか、
  // その中身の代わりに出すビューが答える物（検索の間はビューを出さないので、開いているフォルダ）
  const screenRegion = useScreenRootRegionRef(
    { kind: "screen", id: LIBRARY_SCREEN.id },
    { name: kit.name("library-view"), content: query === undefined ? viewShown : openedShown },
  )
  // ツアーがサンプルのフォルダの作例を指すときの準備（書庫の画面の根に結ぶ）
  const sampleLook = useSampleLookPrepare<HTMLDivElement>()
  const screenRef = useMemo(
    () => joinRefs<HTMLDivElement>(screenRegion, sampleLook, hold),
    [screenRegion, sampleLook, hold],
  )
  const path = useMatomezuState(useShallow(s => pathTo(s.folders, shownFolder, libraryShown)))
  const catalog = useCatalog().core
  const titles = useMatomezuState(
    useShallow(s => path.map(id => folderTitleOf(s, id, namingOf(catalog, s.settings), libraryShown))),
  )
  const rows = useRowsIn(shownFolder)
  const treeWidth = usePluginState(kit, LIBRARY_TREE_WIDTH)
  const setTreeWidth = useSetPluginState(kit, LIBRARY_TREE_WIDTH)
  const resetTreeWidth = useResetPluginState(kit, LIBRARY_TREE_WIDTH)
  // フォルダの中へ入る（ツリーのフォルダの行・パンくず）。幅が狭ければ、木から中身へ替える
  const enter = (folder: string) => {
    panes.openContents()
    arrival.enter(folder)
  }
  useFollowOpened({ root, follows: arrival.follows, picked, rows, opened, libraryShown })
  const openEntryMenu = useContextMenu(LIBRARY_ENTRY_CONTEXT)
  const openReferenceMenu = useContextMenu(LIBRARY_REFERENCE_CONTEXT)
  const { drag, asking, clearing, onPointerDown, answered, cleared } = useLibraryDrag(root, arrival.unfold)
  // ツリーで今いる行
  const current = useMatomezuState(st => treeCurrentOf(st.folders, opened, picked, libraryShown))
  const fileDrop = useLibraryFileDrop()
  const handlers: Omit<Handlers, "tabbable"> = {
    drag,
    files: fileDrop.on,
    menu: (e, row) =>
      row.kind === "reference"
        ? openReferenceMenu(e, { reference: row.id })
        : openEntryMenu(e, { entry: row.id, pressed: { x: e.clientX, y: e.clientY } }),
    opened,
    picked,
    shown: new Set(arrival.unfolded),
    toggle: arrival.toggleUnfolded,
    enter,
    pick: (row, holder) => {
      panes.openContents()
      arrival.pick(row, holder)
    },
    // 開く（フォルダは中へ入る）のは、Enter・右クリックのメニューと同じコマンド
    open: row => openEntry({ entry: row.id }),
  }
  // 中身の代わりに出すビューの映す行の一覧（ShownRowsList）の行の扱い: 書庫の検索の結果と同じ
  const rowHandlers: LibraryRowHandlers = {
    current,
    reveal: arrival.revealListed,
    open: handlers.open,
    menu: (e, row) => {
      arrival.revealListed({ id: row.id, holder: row.holder, holds: holdsRows(row) })
      handlers.menu(e, row)
    },
  }
  useRowFocus({ root, current, picked, reveals: arrival.reveals })
  const here = nameOf({ id: shownFolder, title: titles[titles.length - 1] ?? NO_TITLE })
  // 参照エントリを置くために選んでいる間は、上に選んでいる間の帯を出す（帯の中の焦点にも書庫のキーが効くよう、帯ごと書庫の範囲に入れる）
  return (
    <div
      ref={screenRef}
      className={className === undefined ? styles.chooser : `${styles.chooser} ${className}`}
      data-key-scope={LIBRARY_SCOPE}
    >
      {choosing && <ChooseBand choosing={choosing} />}
      <div
        ref={root}
        className={styles.library}
        data-single={single ? (showContents ? "contents" : "tree") : undefined}
        data-key-scope={LIBRARY_SCOPE}
        tabIndex={-1}
        onPointerDown={onPointerDown}
        style={
          {
            "--library-tree-width": `${treeWidth}px`,
            "--library-tree-min-width": `${TREE_MIN_WIDTH}px`,
            "--library-content-min-width": `${CONTENT_MIN_WIDTH}px`,
          } as CSSProperties
        }
      >
        <div data-library-tree inert={single && showContents} className={styles.left}>
          <LibrarySearch
            query={query}
            onSearch={words => {
              panes.openContents()
              arrival.search(words)
            }}
            onStop={arrival.stopSearch}
            follows={arrival.follows}
            onToggleFollow={arrival.toggleFollow}
          />
          <LibraryTree current={current} unfolded={arrival.unfolded} libraryShown={libraryShown} handlers={handlers} />
        </div>
        <SplitHandle
          direction="row"
          frame={root}
          onMove={(at, length) => setTreeWidth(treeWidthAt(at, length))}
          onReset={() => resetTreeWidth()}
          className={styles.treeSplitter}
          data-tree-splitter
        />
        <div data-library-contents inert={single && !showContents} className={styles.right}>
          {single && (
            <div className={styles.back}>
              <ActionButton raised onClick={panes.backToTree}>
                ‹ {t("Folder tree")}
              </ActionButton>
            </div>
          )}
          {query !== undefined ? (
            <FoundView
              key={query}
              query={query}
              current={current}
              onPick={arrival.reveal}
              onOpen={handlers.open}
              onMenu={(e, row) => {
                arrival.reveal(row)
                handlers.menu(e, row)
              }}
            />
          ) : (
            <>
              <LibraryPath folder={shownFolder} path={path} titles={titles} onEnter={enter} />
              <LibraryTools
                folder={shownFolder}
                single={single}
                showCreate={panes.showCreate}
                onToggleCreate={panes.toggleCreate}
              />
              <FolderContents
                folder={shownFolder}
                name={here}
                systemFolder={openedMark}
                rows={rows}
                picked={picked}
                onPick={arrival.setPicked}
                onOpen={handlers.open}
                onMenu={(e, row) => {
                  arrival.setPicked(row.id)
                  handlers.menu(e, row)
                }}
                listHandlers={rowHandlers}
                drag={drag}
                files={fileDrop.on}
              />
            </>
          )}
        </div>
        {fileDrop.confirm}
        {asking && <MoveClashConfirm asking={asking} onDone={answered} />}
        {clearing && <SettingsClearConfirm clearing={clearing} onDone={cleared} />}
      </div>
    </div>
  )
}
