// 書庫の画面: 左にツリー（一番上に並ぶ行は topRowsOf）、右にパンくずと、開いているフォルダの中身。
// 1 回押すと選び（ツリーのフォルダ・ブック・バインダは、中身の一覧にその中身を出す）、2 回押すと開く（フォルダは中へ入り、ブックとその中のページ・バインダは窓に出す）。
// ブックスクリーンに開く行（ページの在るブック・ワーカーブックと、ブックの中のページ）は、1 回押すと選んで「開く／分割で開く」を出し、2 回押すと全画面で開く（「画面を分割」で出した書庫のスクリーンでは出さない）。
// ゴミ箱は、ツリーでは中を出さず、中身の一覧に捨てた物の一覧を出す（TrashView.tsx）。読めない物は、選べるだけ。開いているフォルダは画面の場所に入り、選んでいる行は入らない（state.ts）
import { type CSSProperties, useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { NO_STATE } from "../../../core/def/plugin-state"
import { namingOf } from "../../../core/entry-titles"
import { HOME_ID, TRASH_ID, UNREADABLE_ID } from "../../../core/folders"
import { systemFolderOf } from "../../../core/folders-tree"
import { useCommand } from "../../../ui/commands"
import { useContextMenu, useToggledMenu } from "../../../ui/context-menu"
import { useMessages } from "../../../ui/i18n"
import {
  usePluginState,
  useReadPluginState,
  useResetPluginState,
  useSetPluginState,
} from "../../../ui/plugin-state-hooks"
import { NO_KIND, NO_KIND_VIEW, useKindView } from "../../../ui/Slot"
import { useCatalog, useMatomezuState, useReadState } from "../../../ui/store-context"
import { useUserSetting } from "../../../ui/view-hooks"
import { ActionButton, controlClass } from "../dialog-host/FormParts"
import { useSampleLookPrepare } from "../examples/hooks"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import { useAnchorsScroll, useScreenRootRegionRef } from "../stand/anchor-context"
import { useRevealable } from "../stand/revealable"
import { EmojiText } from "../text/EmojiText"
import { TextField } from "../text/TextField"
import { LIBRARY_NEW_LANDMARK } from "../usage-tour/page-tour-landmarks"
import { IconButton } from "../utils/IconButton"
import { joinRefs } from "../utils/join-refs"
import { SplitHandle } from "../utils/SplitHandle"
import { Tip } from "../utils/Tip"
import { useSinglePane } from "../utils/useSinglePane"
import { ChooseBand } from "./ChooseBand"
import { ContentEntry } from "./ContentEntry"
import {
  LIBRARY_ADD_PAGE_MENU,
  LIBRARY_ENTRY_CONTEXT,
  LIBRARY_FOLDER_CONTEXT,
  LIBRARY_REFERENCE_CONTEXT,
} from "./commands"
import { holderForNewPage } from "./entries"
import { LIBRARY_BOOK_NEW, LIBRARY_FOLDER_NEW, LIBRARY_PAGE_NEW } from "./entry-commands"
import { FoundView } from "./FoundView"
import { useLibraryFileDrop } from "./file-drop"
import { SYSTEM_FOLDER_VIEW, useSystemFolderShown } from "./folder-view"
import { HistoryButtons } from "./HistoryButtons"
import { useChoosing, useKeepFocusIn, useLibraryShown, useNameOf, useRowsIn } from "./hooks"
import { RevealIcon, RowIcon } from "./icons"
import { LIBRARY_SCOPE, LIBRARY_TREE_AROUND_SCOPE } from "./keys"
import { type Handlers, TreeNode } from "./LibraryTreeRow"
import styles from "./LibraryView.module.css"
import { holdsRows, NO_TITLE, NO_TYPE } from "./library-rows"
import { MoveClashConfirm } from "./MoveClashConfirm"
import { LIBRARY_ENTRY_OPEN } from "./open-commands"
import { folderTitleOf } from "./open-target"
import { usePickRows } from "./RowTable"
import { SettingsClearConfirm } from "./SettingsClearConfirm"
import { LIBRARY_ROW_HANDLERS, type LibraryRowHandlers } from "./ShownRowsList"
import { LIBRARY_SCREEN } from "./screen"
import { type FoundRow, NO_SEARCH, searchWord } from "./search"
import { SHOW_UNREADABLE_FOLDER } from "./show-unreadable"
import type { Arrival } from "./shown-list-rows"
import {
  FOLLOW_OFF,
  LIBRARY_FOLDER,
  LIBRARY_FOLLOW_OFF,
  LIBRARY_LIST_KEPT,
  LIBRARY_PICKED,
  LIBRARY_QUERY,
  LIBRARY_TREE_WIDTH,
  LIBRARY_UNFOLDED,
} from "./state"
import { holdsNothing } from "./system-folders"
import { TrashView } from "./TrashView"
import {
  arrivedAt,
  openedFolderOf,
  openedShownOf,
  pathTo,
  shownFolderOf,
  tabStopOf,
  topRowsOf,
  treeCurrentOf,
  treeRowsOf,
  unfoldable,
} from "./tree"
import { CONTENT_MIN_WIDTH, TREE_MIN_WIDTH, treeWidthAt } from "./tree-width"
import { UnreadableView } from "./UnreadableView"
import { useFollowOpened } from "./useFollowOpened"
import { useLibraryDrag } from "./useLibraryDrag"
import { useRowFocus } from "./useRowFocus"
import { createdIn } from "./workdesk-rows"

// ツリーで追うかを入り切りするボタン（検索の入力の横）: 絵は線で描いた左右向きの矢印 2 本（⇄）。入っている間は薄い地の色を敷く（IconButton の aria-pressed の見た目）。
// 乗せるとすぐ出る吹き出し（Tip）で題を出す
function FollowButton({ label, follows, onToggle }: { label: string; follows: boolean; onToggle: () => void }) {
  return (
    <Tip text={label}>
      <IconButton label={label} title={undefined} aria-pressed={follows} data-library-follow onClick={onToggle}>
        <RevealIcon />
      </IconButton>
    </Tip>
  )
}

// className: 置く側が足す見た目（置き場所の余白に合わせた広げ方など）
export function LibraryView({ className }: { className?: string } = {}) {
  // 根の要素: 焦点のある行が消えたとき、ここへ焦点を置き直す（書庫のキーが効き続けるように）
  const root = useRef<HTMLDivElement>(null)
  useKeepFocusIn(root)
  const t = useMessages(kit)
  const nameOf = useNameOf()
  const read = useReadState()
  const openEntry = useCommand(LIBRARY_ENTRY_OPEN.id).run
  const choosing = useChoosing()
  const value = usePluginState(kit, LIBRARY_FOLDER)
  const setFolder = useSetPluginState(kit, LIBRARY_FOLDER)
  const pickedState = usePluginState(kit, LIBRARY_PICKED)
  const picked = pickedState === NO_STATE ? undefined : pickedState
  const setPickedState = useSetPluginState(kit, LIBRARY_PICKED)
  const resetPicked = useResetPluginState(kit, LIBRARY_PICKED)
  // 行 id を選ぶ（undefined なら選ぶのをやめる）
  const setPicked = useCallback(
    (id: string | undefined) => (id === undefined ? resetPicked() : setPickedState(id)),
    [setPickedState, resetPicked],
  )
  const libraryShown = useLibraryShown()
  const opened = useMatomezuState(s => openedFolderOf(s.folders, value, libraryShown))
  // 映す行の一覧を出したままにしているシステムフォルダ（LIBRARY_LIST_KEPT）と、中身の一覧に出すフォルダ
  const listedState = usePluginState(kit, LIBRARY_LIST_KEPT)
  const setListed = useSetPluginState(kit, LIBRARY_LIST_KEPT)
  const resetListed = useResetPluginState(kit, LIBRARY_LIST_KEPT)
  const listed = listedState === NO_STATE ? undefined : listedState
  const shownFolder = useMatomezuState(s => shownFolderOf(s.folders, value, listed, libraryShown))
  const openedShown = useMatomezuState(useShallow(s => openedShownOf(s.folders, shownFolder, libraryShown.desks)))
  const openedMark = useMatomezuState(s => systemFolderOf(s.folders[shownFolder]))
  const viewShown = useSystemFolderShown(openedMark ?? NO_KIND, openedShown)
  // 「検索」を押して探している言葉
  const queryState = usePluginState(kit, LIBRARY_QUERY)
  const query = queryState === NO_STATE ? undefined : queryState
  // 書庫の画面を名乗る（コントロールセンターの中に描いても、囲んだ所は書庫のスクリーンの物）。鳥レンジ表示対象は開いているフォルダか、
  // その中身の代わりに出すビューが答える物（検索の間はビューを出さないので、開いているフォルダ）
  // フォルダの木と中身の並びはそれぞれスクロールするので、画面区画を名乗る（鳥ツールで囲んだ所が行と一緒に動く）
  const treeRegion = useAnchorsScroll(kit.name("library-tree"))
  const contentsRegion = useAnchorsScroll(kit.name("library-contents"))
  const screenRegion = useScreenRootRegionRef(
    { kind: "screen", id: LIBRARY_SCREEN.id },
    { name: kit.name("library-view"), content: query === undefined ? viewShown : openedShown },
  )
  // ツアーがサンプルのフォルダの作例を指すときの準備（書庫の画面の根に結ぶ）
  const sampleLook = useSampleLookPrepare<HTMLDivElement>()
  const [held, setHeld] = useState<"tree" | "contents" | "create">()
  const hold = useRevealable({
    hold: el => {
      if (el.closest("[data-folded]")) setHeld("create")
      else if (el.closest("[data-library-contents]")) setHeld("contents")
      else if (el.closest("[data-library-tree]")) setHeld("tree")
      return () => setHeld(undefined)
    },
  })
  const screenRef = useMemo(
    () => joinRefs<HTMLDivElement>(screenRegion, sampleLook, hold),
    [screenRegion, sampleLook, hold],
  )
  // 開いているシステムフォルダの、中身の代わりに出すビュー（folder-view.tsx。無ければ NO_KIND_VIEW）
  const FolderView = useKindView(SYSTEM_FOLDER_VIEW, openedMark ?? NO_KIND)
  const path = useMatomezuState(useShallow(s => pathTo(s.folders, shownFolder, libraryShown)))
  const catalog = useCatalog().core
  // 道具の行（作るボタンと元に戻す・やり直す）を出すか: ゴミ箱・読めない物のフォルダと、物を置かせないシステムフォルダでは、行を丸ごと隠す
  const showsTools = shownFolder !== TRASH_ID && shownFolder !== UNREADABLE_ID && !holdsNothing(catalog, openedMark)
  const titles = useMatomezuState(
    useShallow(s => path.map(id => folderTitleOf(s, id, namingOf(catalog, s.settings), libraryShown))),
  )
  const rows = useRowsIn(shownFolder)
  const unreadableShown = useUserSetting(SHOW_UNREADABLE_FOLDER.id) === true
  // 読めない物のフォルダの直下の物の数（在る間は、設定がオフでも、ツリーの下に出して開けるようにする）
  const unreadableCount = useMatomezuState(s => s.unreadableFolder.length)
  const pick = usePickRows(
    rows.map(r => r.id),
    picked,
    setPicked,
  ) // 中身の並びは、行を選ぶ枠が測り、画面区画も名乗る
  const listRef = pick.list.ref
  const contentsRef = useMemo(() => joinRefs<HTMLUListElement>(listRef, contentsRegion), [listRef, contentsRegion])

  // 新しいブック・フォルダを作る先（開いているのがブック・バインダなら、それを入れているフォルダ。ゴミ箱なら無い）
  // 作業机とその下では、ワークルームのフォルダが作る先（作れないので、ボタンは押せない）
  const pageInto = useMatomezuState(s => holderForNewPage(s.folders, createdIn(s.folders, shownFolder)))
  const bookNew = useCommand(LIBRARY_BOOK_NEW.id, { folder: shownFolder })
  const folderNew = useCommand(LIBRARY_FOLDER_NEW.id, { folder: shownFolder })
  const pageNew = useCommand(LIBRARY_PAGE_NEW.id, { folder: shownFolder })
  const addPageMenu = useToggledMenu(LIBRARY_ADD_PAGE_MENU)
  const addPage = useRef<HTMLSpanElement>(null)
  const newLandmark = useLandmarkRef<HTMLDivElement>(LIBRARY_NEW_LANDMARK.id)
  const unfolded = usePluginState(kit, LIBRARY_UNFOLDED)
  const setUnfolded = useSetPluginState(kit, LIBRARY_UNFOLDED)
  const readUnfolded = useReadPluginState(kit, LIBRARY_UNFOLDED)
  const shown = new Set(unfolded)
  // ツリーで追うか（⇄ のボタン。既定は追う）
  const follows = usePluginState(kit, LIBRARY_FOLLOW_OFF) !== FOLLOW_OFF
  const setFollowOff = useSetPluginState(kit, LIBRARY_FOLLOW_OFF)
  const resetFollowOff = useResetPluginState(kit, LIBRARY_FOLLOW_OFF)
  // 行を押して移る: 開くフォルダ・選ぶ行・ツリーで中を出すフォルダを、コマンドで移る所（tree-goto.ts の goTo）と同じ arrivedAt で置き直す。
  // 追う間は、中を出せる行（unfolds）ならその行の中もツリーに出す。検索をやめるかは、呼ぶ所が決める（中へ入る enter だけがやめる）
  const arrive = (row: { id: string; holder: string; holds: boolean }, unfolds: boolean) => {
    const next = arrivedAt(read().folders, row, unfolded, libraryShown, follows && unfolds)
    if (next.folder !== opened) setFolder(next.folder)
    setPicked(next.picked)
    if (next.unfolded !== unfolded) setUnfolded([...next.unfolded])
  }
  // 検索: 入力Formに打っている途中の言葉 typed（探している言葉は query）
  const treeWidth = usePluginState(kit, LIBRARY_TREE_WIDTH)
  const setTreeWidth = useSetPluginState(kit, LIBRARY_TREE_WIDTH)
  const resetTreeWidth = useResetPluginState(kit, LIBRARY_TREE_WIDTH)
  const setQuery = useSetPluginState(kit, LIBRARY_QUERY)
  const resetQuery = useResetPluginState(kit, LIBRARY_QUERY)
  const [typed, setTyped] = useState(query ?? "")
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
  const searchForm = useId()
  // 検索をやめたら（フォルダの中へ入った・コマンドがやめた）、入力Formも空にする
  useEffect(() => {
    if (query === undefined) setTyped("")
  }, [query])
  // フォルダの中へ入る（ツリーのフォルダの行・パンくず）: 検索していればやめ、中身の一覧にその中身を出す
  const enter = (folder: string) => {
    setContents(true)
    if (query !== undefined) resetQuery()
    if (listed !== undefined) resetListed()
    arrive({ id: folder, holder: folder, holds: true }, unfoldable(folder, true))
  }
  // 読めない物のフォルダを開く（ツリーの下の ⚠ の行）: 選んでいる行も外す
  const openUnreadable = () => enter(UNREADABLE_ID)
  // 検索の結果を押した回数: 同じ行を押し直しても、ツリーをその行まで送り直す
  const [reveals, setReveals] = useState(0)
  const reveal = (row: FoundRow) => {
    arrive({ id: row.id, holder: row.holder, holds: holdsRows(row) }, unfoldable(row.id, holdsRows(row)))
    setReveals(n => n + 1)
  }
  useFollowOpened({ root, follows, picked, rows, opened, libraryShown })
  const openEntryMenu = useContextMenu(LIBRARY_ENTRY_CONTEXT)
  const openFolderMenu = useContextMenu(LIBRARY_FOLDER_CONTEXT)
  const openReferenceMenu = useContextMenu(LIBRARY_REFERENCE_CONTEXT)
  const { drag, asking, clearing, onPointerDown, answered, cleared } = useLibraryDrag(root, id => {
    const now = readUnfolded()
    if (!now.includes(id) && read().folders[id] !== undefined && id !== TRASH_ID) setUnfolded([...now, id])
  })
  // Tab で止まる行: ツリーは今いる行（出ていなければ書庫ホーム）、中身の一覧は選んでいる行（無ければ最初の行）
  const current = useMatomezuState(st => treeCurrentOf(st.folders, opened, picked, libraryShown))
  const treeStop = useMatomezuState(
    st =>
      tabStopOf(
        treeRowsOf(st.folders, unfolded, unreadableShown, libraryShown).map(r => r.id),
        current,
        HOME_ID,
      ) ?? HOME_ID,
  )
  const fileDrop = useLibraryFileDrop()
  const handlers: Handlers = {
    drag,
    files: fileDrop.on,
    menu: (e, row) =>
      row.kind === "reference"
        ? openReferenceMenu(e, { reference: row.id })
        : openEntryMenu(e, { entry: row.id, pressed: { x: e.clientX, y: e.clientY } }),
    opened,
    picked,
    shown,
    toggle: id => setUnfolded(shown.has(id) ? unfolded.filter(x => x !== id) : [...unfolded, id]),
    enter,
    pick: (row, holder) => {
      setContents(true)
      arrive({ id: row.id, holder, holds: false }, unfoldable(row.id, holdsRows(row)))
    },
    // 開く（フォルダは中へ入る）のは、Enter・右クリックのメニューと同じコマンド
    open: row => openEntry({ entry: row.id }),
    tabbable: treeStop,
  }
  // 中身の代わりに出すビューの映す行の一覧（ShownRowsList）の行の扱い: 書庫の検索の結果と同じ。行を押してフォルダの木で移っても、一覧は出したまま
  const revealListed = (to: Arrival) => {
    if (listed !== shownFolder) setListed(shownFolder)
    arrive(to, unfoldable(to.id, to.holds))
    setReveals(n => n + 1)
  }
  const rowHandlers: LibraryRowHandlers = {
    current,
    reveal: revealListed,
    open: handlers.open,
    menu: (e, row) => {
      revealListed({ id: row.id, holder: row.holder, holds: holdsRows(row) })
      handlers.menu(e, row)
    },
  }
  useRowFocus({ root, current, picked, reveals })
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
          <search>
            <form
              id={searchForm}
              className={styles.search}
              onSubmit={e => {
                e.preventDefault()
                if (searchWord(typed) === NO_SEARCH) resetQuery()
                else {
                  setContents(true)
                  setQuery(typed.trim())
                  if (listed !== undefined) resetListed()
                }
              }}
            >
              <TextField
                className={controlClass}
                aria-label={t("Search by name")}
                placeholder={t("Search by name")}
                value={typed}
                onChange={e => {
                  setTyped(e.target.value)
                  // 入力Formを空にしたら、元の表示に戻す
                  if (e.target.value === "") resetQuery()
                }}
              />
              <ActionButton form={searchForm} raised>
                {t("Search")}
              </ActionButton>
              <FollowButton
                label={t("Follow in the tree")}
                follows={follows}
                onToggle={() => (follows ? setFollowOff(FOLLOW_OFF) : resetFollowOff())}
              />
            </form>
          </search>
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
                <TreeNode key={top.id} row={top} holder={top.id} depth={0} handlers={handlers} />
              ))}
            </ul>
          </nav>
          {unreadableCount > 0 && (
            <button type="button" className={styles.unreadableNotice} onClick={openUnreadable}>
              {t("⚠ Unreadable: {count}", { count: unreadableCount })}
            </button>
          )}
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
              <ActionButton
                raised
                onClick={() => {
                  setContents(false)
                  setCreating(false)
                }}
              >
                ‹ {t("Folder tree")}
              </ActionButton>
            </div>
          )}
          {query !== undefined ? (
            <FoundView
              key={query}
              query={query}
              current={current}
              onPick={reveal}
              onOpen={handlers.open}
              onMenu={(e, row) => {
                reveal(row)
                handlers.menu(e, row)
              }}
            />
          ) : (
            <>
              <nav className={styles.path} aria-label={t("Where it is")}>
                {path.map((id, i) => (
                  <span key={id}>
                    {i > 0 && <span className={styles.sep}>›</span>}
                    <button
                      type="button"
                      className={styles.crumb}
                      aria-current={id === shownFolder ? "true" : undefined}
                      onClick={() => enter(id)}
                    >
                      <EmojiText text={nameOf({ id, title: titles[i] ?? NO_TITLE })} />
                    </button>
                  </span>
                ))}
              </nav>
              {showsTools && (
                <div className={styles.tools}>
                  {single && (bookNew.shown || folderNew.shown || (pageInto !== undefined && pageNew.shown)) && (
                    <ActionButton raised pressed={showCreate} onClick={() => setCreating(!creating)}>
                      {t("New item")} ⌄
                    </ActionButton>
                  )}
                  <div
                    className={styles.creates}
                    ref={newLandmark}
                    data-folded={single && !showCreate}
                    inert={single && !showCreate}
                  >
                    {/* ブック・フォルダを作る先は、コマンドが決める（ゴミ箱の外なら、どこにも在る） */}
                    {/* 参照エントリを置くために選んでいる間は、ブックを作るボタンを出さない（コマンドが出ていない） */}
                    {bookNew.shown && (
                      <ActionButton
                        raised
                        disabled={!bookNew.enabled}
                        onClick={() => bookNew.run({ folder: shownFolder })}
                      >
                        <span className={styles.create}>
                          <RowIcon row={{ kind: "book", type: NO_TYPE }} className={styles.icon} />
                          {t("Create book")}
                        </span>
                      </ActionButton>
                    )}
                    {folderNew.shown && (
                      <ActionButton
                        raised
                        disabled={!folderNew.enabled}
                        onClick={() => folderNew.run({ folder: shownFolder })}
                      >
                        <span className={styles.create}>
                          <RowIcon row={{ kind: "folder", type: NO_TYPE }} className={styles.icon} />
                          {t("New folder")}
                        </span>
                      </ActionButton>
                    )}

                    {pageInto !== undefined && pageNew.shown && (
                      <span ref={addPage} onPointerDown={addPageMenu.pressed}>
                        <ActionButton
                          raised
                          disabled={!pageNew.enabled}
                          onClick={() => {
                            const r = addPage.current?.getBoundingClientRect()
                            if (r) addPageMenu.open({ x: r.left, y: r.bottom + 4 }, { folder: pageInto })
                          }}
                        >
                          <span className={styles.create}>
                            <RowIcon row={{ kind: "page", type: NO_TYPE }} className={styles.icon} />
                            {t("Create page")}
                          </span>
                        </ActionButton>
                      </span>
                    )}
                  </div>
                  <HistoryButtons />
                </div>
              )}
              {FolderView !== NO_KIND_VIEW ? (
                <LIBRARY_ROW_HANDLERS.Provider value={rowHandlers}>
                  <FolderView />
                </LIBRARY_ROW_HANDLERS.Provider>
              ) : shownFolder === TRASH_ID ? (
                <TrashView picked={picked} onPick={setPicked} />
              ) : shownFolder === UNREADABLE_ID ? (
                <UnreadableView picked={picked} onPick={setPicked} />
              ) : rows.length === 0 ? (
                <p
                  className={styles.blank}
                  {...fileDrop.on(shownFolder)}
                  onContextMenu={e =>
                    openFolderMenu(e, { folder: shownFolder, pressed: { x: e.clientX, y: e.clientY } })
                  }
                >
                  {t("Nothing inside")}
                </p>
              ) : (
                <ul
                  className={styles.contents}
                  aria-label={t("Contents of {name}", { name: here })}
                  {...fileDrop.on(shownFolder)}
                  onContextMenu={e =>
                    openFolderMenu(e, { folder: shownFolder, pressed: { x: e.clientX, y: e.clientY } })
                  }
                  // ドラッグのあとの click は、useLibraryDrag が止める
                  {...pick.list}
                  ref={contentsRef}
                >
                  {rows.map(row => (
                    <ContentEntry
                      key={row.id}
                      row={row}
                      pressProps={pick.row(row.id)}
                      holder={shownFolder}
                      drag={drag}
                      files={fileDrop.on}
                      onOpen={() => handlers.open(row)}
                      onMenu={e => {
                        setPicked(row.id)
                        handlers.menu(e, row)
                      }}
                    />
                  ))}
                </ul>
              )}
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
