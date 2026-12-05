// 書庫の画面: 左にツリー（書庫ホームとゴミ箱が一番上に並ぶ）、右にパンくずと、開いているフォルダの中身。
// 1 回押すと選び（ツリーのフォルダ・ブック・バインダは、中身の一覧にその中身を出す）、2 回押すと開く（フォルダは中へ入り、ブックとその中のページ・バインダは窓に出す）。
// ブックスクリーンに開く行（ページの在るブック・ワーカーブックと、ブックの中のページ）は、1 回押すと選んで「開く／分割で開く」を出し、2 回押すと全画面で開く（「画面を分割」で出した書庫のスクリーンでは出さない）。
// ゴミ箱は、ツリーでは中を出さず、中身の一覧に捨てた物の一覧を出す（TrashView.tsx）。読めない物は、選べるだけ。開いているフォルダは画面の場所に入り、選んでいる行は入らない（state.ts）
import { type CSSProperties, type MouseEvent, useCallback, useEffect, useId, useRef, useState } from "react"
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
import { kit } from "../kit"
import { OneLineText } from "../text/OneLineText"
import { TextField } from "../text/TextField"
import { IconButton } from "../utils/IconButton"
import { SplitHandle } from "../utils/SplitHandle"
import { ChooseBand } from "./ChooseBand"
import {
  LIBRARY_ADD_PAGE_MENU,
  LIBRARY_BOOK_NEW,
  LIBRARY_ENTRY_CONTEXT,
  LIBRARY_ENTRY_OPEN,
  LIBRARY_FOLDER_CONTEXT,
  LIBRARY_FOLDER_NEW,
  LIBRARY_PAGE_NEW,
  LIBRARY_REFERENCE_CONTEXT,
} from "./commands"
import { holderForNewPage } from "./entries"
import { FoundView } from "./FoundView"
import { type LibraryFileDrop, useLibraryFileDrop } from "./file-drop"
import { SYSTEM_FOLDER_VIEW } from "./folder-view"
import { HistoryButtons } from "./HistoryButtons"
import {
  NOT_BELOW_STAGE,
  useChoosing,
  useKeepFocusIn,
  useLibraryRows,
  useLibraryShown,
  useNameOf,
  useOpenedAbove,
} from "./hooks"
import { CHEVRON, REVEAL, RowIcon, TRASH } from "./icons"
import {
  LIBRARY_CONTENTS_AROUND_SCOPE,
  LIBRARY_CONTENTS_SCOPE,
  LIBRARY_FOUND_SCOPE,
  LIBRARY_SCOPE,
  LIBRARY_TREE_AROUND_SCOPE,
  LIBRARY_TREE_SCOPE,
} from "./keys"
import styles from "./LibraryView.module.css"
import { holdsRows, type LibraryRow, NO_TITLE, NO_TYPE, rowsIn } from "./library-rows"
import { MoveClashConfirm } from "./MoveClashConfirm"
import { folderTitleOf } from "./open-target"
import { RowPressOf } from "./RowPress"
import { usePickRows } from "./RowTable"
import { revealedOf } from "./reveal-opened"
import { SettingsClearConfirm } from "./SettingsClearConfirm"
import { type FoundRow, NO_SEARCH, searchWord } from "./search"
import { SHOW_UNREADABLE_FOLDER } from "./show-unreadable"
import { LIBRARY_FOLDER, LIBRARY_PICKED, LIBRARY_QUERY, LIBRARY_TREE_WIDTH, LIBRARY_UNFOLDED } from "./state"
import { holdsNothing } from "./system-folders"
import { TrashView } from "./TrashView"
import { arrivedAt, openedFolderOf, pathTo, tabStopOf, topIdsOf, treeCurrentOf, treeRowsOf, unfoldable } from "./tree"
import { CONTENT_MIN_WIDTH, TREE_MIN_WIDTH, treeWidthAt } from "./tree-width"
import { UnreadableView } from "./UnreadableView"
import { type LibraryDrag, useLibraryDrag } from "./useLibraryDrag"
import { createdIn } from "./workdesk-rows"

// 一番上に並ぶフォルダの行（書庫ホームとゴミ箱と、設定がオンなら読めない物のフォルダ。名前は画面が付ける）
const topRowsOf = (unreadableShown: boolean): readonly LibraryRow[] =>
  topIdsOf(unreadableShown).map(id => ({
    kind: "folder",
    id,
    title: NO_TITLE,
    type: NO_TYPE,
    readable: true,
    locked: false,
  }))
const TOPS = topRowsOf(false)
const TOPS_WITH_UNREADABLE = topRowsOf(true)

// フォルダ folder の直下の行
const useRowsIn = (folder: string): readonly LibraryRow[] =>
  useLibraryRows(folder, (s, naming, shown) => rowsIn(s, folder, naming, shown))

interface Handlers {
  opened: string
  picked: string | undefined
  shown: ReadonlySet<string> // 中を出しているフォルダ
  toggle(id: string): void
  enter(folder: string): void // フォルダの中身を中身の一覧に出す
  pick(row: LibraryRow, holder: string): void
  open(row: LibraryRow): void
  menu(e: MouseEvent, row: LibraryRow): void // 行の右クリックのメニューを開く
  drag: LibraryDrag | null
  files: LibraryFileDrop["on"] // 外から落としたファイルを受ける（落とすと入るフォルダの id で）
  tabbable: string // ツリーで Tab で止まる行（今いる行。ツリーに出ていなければ書庫ホーム）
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
  // 開いているシステムフォルダの、中身の代わりに出すビュー（folder-view.tsx。無ければ NO_KIND_VIEW）
  const openedMark = useMatomezuState(s => systemFolderOf(s.folders[opened]))
  const FolderView = useKindView(SYSTEM_FOLDER_VIEW, openedMark ?? NO_KIND)
  const path = useMatomezuState(useShallow(s => pathTo(s.folders, opened, libraryShown)))
  const catalog = useCatalog().core
  // 道具の行（作るボタンと元に戻す・やり直す）を出すか: ゴミ箱・読めない物のフォルダと、物を置かせないシステムフォルダでは、行を丸ごと隠す
  const showsTools = opened !== TRASH_ID && opened !== UNREADABLE_ID && !holdsNothing(catalog, openedMark)
  const titles = useMatomezuState(
    useShallow(s => path.map(id => folderTitleOf(s, id, namingOf(catalog, s.settings), libraryShown))),
  )
  const rows = useRowsIn(opened)
  const unreadableShown = useUserSetting(SHOW_UNREADABLE_FOLDER.id) === true
  // 読めない物のフォルダの直下の物の数（在る間は、設定がオフでも、ツリーの下に出して開けるようにする）
  const unreadableCount = useMatomezuState(s => s.unreadableFolder.length)
  const pick = usePickRows(
    rows.map(r => r.id),
    picked,
    setPicked,
  )
  // 新しいブック・フォルダを作る先（開いているのがブック・バインダなら、それを入れているフォルダ。ゴミ箱なら無い）
  // 作業机とその下では、ワークルームのフォルダが作る先（作れないので、ボタンは押せない）
  const pageInto = useMatomezuState(s => holderForNewPage(s.folders, createdIn(s.folders, opened)))
  const bookNew = useCommand(LIBRARY_BOOK_NEW.id, { folder: opened })
  const folderNew = useCommand(LIBRARY_FOLDER_NEW.id, { folder: opened })
  const pageNew = useCommand(LIBRARY_PAGE_NEW.id, { folder: opened })
  const addPageMenu = useToggledMenu(LIBRARY_ADD_PAGE_MENU)
  const addPage = useRef<HTMLSpanElement>(null)
  const unfolded = usePluginState(kit, LIBRARY_UNFOLDED)
  const setUnfolded = useSetPluginState(kit, LIBRARY_UNFOLDED)
  const readUnfolded = useReadPluginState(kit, LIBRARY_UNFOLDED)
  const shown = new Set(unfolded)
  // 行へ移る: 開くフォルダ・選ぶ行・ツリーで中を出すフォルダを置き直す
  const arrive = (row: { id: string; holder: string; holds: boolean }) => {
    const next = arrivedAt(read().folders, row, unfolded, libraryShown)
    if (next.folder !== opened) setFolder(next.folder)
    setPicked(next.picked)
    if (next.unfolded !== unfolded) setUnfolded([...next.unfolded])
  }
  // 検索: 入力Formに打っている途中の言葉 typed と、「検索」を押して探している言葉 query
  const queryState = usePluginState(kit, LIBRARY_QUERY)
  const query = queryState === NO_STATE ? undefined : queryState
  const treeWidth = usePluginState(kit, LIBRARY_TREE_WIDTH)
  const setTreeWidth = useSetPluginState(kit, LIBRARY_TREE_WIDTH)
  const resetTreeWidth = useResetPluginState(kit, LIBRARY_TREE_WIDTH)
  const setQuery = useSetPluginState(kit, LIBRARY_QUERY)
  const resetQuery = useResetPluginState(kit, LIBRARY_QUERY)
  const [typed, setTyped] = useState(query ?? "")
  const searchForm = useId()
  // 検索をやめたら（フォルダの中へ入った・コマンドがやめた）、入力Formも空にする
  useEffect(() => {
    if (query === undefined) setTyped("")
  }, [query])
  // フォルダの中へ入る（ツリーのフォルダの行・パンくず）: 検索していればやめ、中身の一覧にその中身を出す
  const enter = (folder: string) => {
    if (query !== undefined) resetQuery()
    arrive({ id: folder, holder: folder, holds: true })
  }
  // 読めない物のフォルダを開く（ツリーの下の ⚠ の行）: 選んでいる行も外す
  const openUnreadable = () => enter(UNREADABLE_ID)
  // 検索の結果を押した回数: 同じ行を押し直しても、ツリーをその行まで送り直す
  const [reveals, setReveals] = useState(0)
  const reveal = (row: FoundRow) => {
    arrive({ id: row.id, holder: row.holder, holds: holdsRows(row) })
    setReveals(n => n + 1)
  }
  // 開いている所をツリーで示す（検索の入力の横のボタン。上下に並んだブックスクリーンの今のステージで開いている物の行まで、その道だけを開いてほかは閉じ、
  // その行を選んで焦点を移す。検索していればやめる）。ブックスクリーンと並んでいない間はボタンを出さず、行が書庫に無い物（ゴミ箱の中など）を開いている間は押せない
  const openedAbove = useOpenedAbove()
  const revealable = useMatomezuState(
    s => openedAbove !== NOT_BELOW_STAGE && revealedOf(s.folders, openedAbove, libraryShown) !== undefined,
  )
  const focusRevealed = useRef(false)
  const revealOpened = () => {
    if (openedAbove === NOT_BELOW_STAGE) return
    const next = revealedOf(read().folders, openedAbove, libraryShown)
    if (next === undefined) return
    if (query !== undefined) resetQuery()
    if (next.folder !== opened) setFolder(next.folder)
    setPicked(next.picked)
    setUnfolded([...next.unfolded])
    focusRevealed.current = true
    setReveals(n => n + 1)
  }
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
    pick: (row, holder) => arrive({ id: row.id, holder, holds: false }),
    // 開く（フォルダは中へ入る）のは、Enter・右クリックのメニューと同じコマンド
    open: row => openEntry({ entry: row.id }),
    tabbable: treeStop,
  }
  // キーで選ぶ行が変わったら、焦点もその行へ移す（ツリー・検索の結果の中に焦点があればツリーの今いる行へ、中身の一覧の中に在れば選んでいる行へ。
  // 行の外（余白）に焦点が在っても、その側の行へ移す）。行のボタンは、入っている所の範囲を自分で名乗る
  useEffect(() => {
    const at = document.activeElement
    const named = at instanceof HTMLElement ? at.closest<HTMLElement>("[data-key-scope]")?.dataset.keyScope : undefined
    const scope =
      named === LIBRARY_TREE_AROUND_SCOPE
        ? LIBRARY_TREE_SCOPE
        : named === LIBRARY_CONTENTS_AROUND_SCOPE
          ? LIBRARY_CONTENTS_SCOPE
          : named
    const id =
      scope === LIBRARY_TREE_SCOPE || scope === LIBRARY_FOUND_SCOPE
        ? current
        : scope === LIBRARY_CONTENTS_SCOPE
          ? picked
          : undefined
    if (id === undefined) return
    const to = [
      ...(root.current?.querySelectorAll<HTMLElement>(`[data-library-row][data-key-scope="${scope}"]`) ?? []),
    ].find(r => r.dataset.libraryRow === id)
    if (to && to !== at) to.focus()
  }, [current, picked])
  // ツリーで今いる行が変わったら（パンくずで移ったなど）と、検索の結果を押すたびに、その行が見える所までツリーを送る（見えていれば動かさない）
  // biome-ignore lint/correctness/useExhaustiveDependencies: reveals は検索の結果を押し直したときにも送るための合図
  useEffect(() => {
    const row = root.current?.querySelector<HTMLElement>(
      `[data-library-row="${CSS.escape(current)}"][data-key-scope="${LIBRARY_TREE_SCOPE}"]`,
    )
    row?.scrollIntoView({ block: "nearest" })
    // 開いている所を示したときは、その行へ焦点も移す
    if (focusRevealed.current) {
      focusRevealed.current = false
      row?.focus()
    }
  }, [current, reveals])
  const here = nameOf({ id: opened, title: titles[titles.length - 1] ?? NO_TITLE })
  // 参照エントリを置くために選んでいる間は、上に選んでいる間の帯を出す（帯の中の焦点にも書庫のキーが効くよう、帯ごと書庫の範囲に入れる）
  return (
    <div
      className={className === undefined ? styles.chooser : `${styles.chooser} ${className}`}
      data-key-scope={LIBRARY_SCOPE}
    >
      {choosing && <ChooseBand choosing={choosing} />}
      <div
        ref={root}
        className={styles.library}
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
        <div className={styles.left}>
          <search>
            <form
              id={searchForm}
              className={styles.search}
              onSubmit={e => {
                e.preventDefault()
                if (searchWord(typed) === NO_SEARCH) resetQuery()
                else setQuery(typed.trim())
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
              {openedAbove !== NOT_BELOW_STAGE && (
                <IconButton
                  label={t("Show the open one in the tree")}
                  aria-disabled={!revealable}
                  data-library-reveal
                  onClick={() => {
                    if (revealable) revealOpened()
                  }}
                >
                  {REVEAL}
                </IconButton>
              )}
            </form>
          </search>
          {/* 行の外（余白）を押したら、ここが焦点を受ける（矢印だけが効く） */}
          <nav
            className={styles.tree}
            aria-label={t("Folders")}
            data-key-scope={LIBRARY_TREE_AROUND_SCOPE}
            tabIndex={-1}
          >
            <ul className={styles.rows}>
              {(unreadableShown ? TOPS_WITH_UNREADABLE : TOPS).map(top => (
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
        <div className={styles.right}>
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
                      aria-current={id === opened ? "true" : undefined}
                      onClick={() => enter(id)}
                    >
                      {nameOf({ id, title: titles[i] ?? NO_TITLE })}
                    </button>
                  </span>
                ))}
              </nav>
              {showsTools && (
                <div className={styles.tools}>
                  {/* ブック・フォルダを作る先は、コマンドが決める（ゴミ箱の外なら、どこにも在る） */}
                  {/* 参照エントリを置くために選んでいる間は、ブックを作るボタンを出さない（コマンドが出ていない） */}
                  {bookNew.shown && (
                    <ActionButton raised disabled={!bookNew.enabled} onClick={() => bookNew.run({ folder: opened })}>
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
                      onClick={() => folderNew.run({ folder: opened })}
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
                  <HistoryButtons />
                </div>
              )}
              {FolderView !== NO_KIND_VIEW ? (
                <FolderView />
              ) : opened === TRASH_ID ? (
                <TrashView picked={picked} onPick={setPicked} />
              ) : opened === UNREADABLE_ID ? (
                <UnreadableView picked={picked} onPick={setPicked} />
              ) : rows.length === 0 ? (
                <p
                  className={styles.blank}
                  {...fileDrop.on(opened)}
                  onContextMenu={e => openFolderMenu(e, { folder: opened, pressed: { x: e.clientX, y: e.clientY } })}
                >
                  {t("Nothing inside")}
                </p>
              ) : (
                <ul
                  className={styles.contents}
                  aria-label={t("Contents of {name}", { name: here })}
                  {...fileDrop.on(opened)}
                  onContextMenu={e => openFolderMenu(e, { folder: opened, pressed: { x: e.clientX, y: e.clientY } })}
                  // ドラッグのあとの click は、useLibraryDrag が止める
                  {...pick.list}
                >
                  {rows.map(row => (
                    <ContentEntry
                      key={row.id}
                      row={row}
                      pressProps={pick.row(row.id)}
                      holder={opened}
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

// ドラッグ中の行の印: 掴んだ行（data-dragging）と、落とす所の行（data-drop に、中へ・前・後ろ）
const dragMarks = (drag: LibraryDrag | null, zone: string, row: string) => ({
  "data-dragging": drag?.id === row ? true : undefined,
  "data-drop": drag?.aim?.zone === zone && drag.aim.row === row ? drag.aim.where : undefined,
})

// 中身の一覧の 1 つ（大きなアイコンと名前）。押して選び、ダブルクリックで開く（ページの在るワーカーブックは RowPressOf）
function ContentEntry({
  row,
  pressProps,
  holder,
  drag,
  files,
  onOpen,
  onMenu,
}: {
  row: LibraryRow
  pressProps: { onClick: () => void } & Record<string, unknown>
  holder: string
  drag: LibraryDrag | null
  files: LibraryFileDrop["on"]
  onOpen: () => void
  onMenu: (e: MouseEvent) => void
}) {
  const t = useMessages(kit)
  const nameOf = useNameOf()
  const { onClick, ...marks } = pressProps
  return (
    <RowPressOf row={row} click={onClick} open={onOpen}>
      {press => (
        <li>
          {press.bubble}
          <button
            type="button"
            className={styles.entry}
            {...marks}
            data-holder={holder}
            data-reference={row.kind === "reference" ? "" : undefined}
            data-unchoosable={press.faded || undefined}
            {...dragMarks(drag, LIBRARY_CONTENTS_SCOPE, row.id)}
            {...(row.kind === "folder" ? files(row.id) : files(holder, false))}
            onClick={press.onClick}
            onDoubleClick={press.onDoubleClick}
            onContextMenu={onMenu}
          >
            <RowIcon row={row} className={styles.bigIcon} />
            <span className={row.readable ? styles.caption : `${styles.caption} ${styles.unreadable}`}>
              {nameOf(row)}
            </span>
            {!row.readable && <span className={styles.note}>{t("Cannot be read")}</span>}
          </button>
        </li>
      )}
    </RowPressOf>
  )
}

// ツリーの 1 行と、中を出していればその下の行
function TreeNode({
  row,
  holder,
  depth,
  handlers,
}: {
  row: LibraryRow
  holder: string
  depth: number
  handlers: Handlers
}) {
  const t = useMessages(kit)
  const nameOf = useNameOf()
  const name = nameOf(row)
  const holds = holdsRows(row)
  // ゴミ箱の中は、ツリーに出さない
  const unfolds = unfoldable(row.id, holds)
  const open = unfolds && handlers.shown.has(row.id)
  return (
    <RowPressOf
      row={row}
      click={() => (holds ? handlers.enter(row.id) : handlers.pick(row, holder))}
      open={() => handlers.open(row)}
    >
      {press => (
        <li>
          {press.bubble}
          <div className={styles.node} style={{ paddingLeft: depth * 14 }}>
            {unfolds ? (
              <button
                type="button"
                className={styles.toggle}
                data-open={open}
                aria-expanded={open}
                aria-label={t(open ? "Hide what is inside {name}" : "Show what is inside {name}", { name })}
                onClick={() => handlers.toggle(row.id)}
              >
                <span className={styles.mark}>{CHEVRON}</span>
              </button>
            ) : (
              <span className={styles.toggle} />
            )}
            <button
              type="button"
              className={styles.name}
              data-library-row={row.id}
              data-key-scope={LIBRARY_TREE_SCOPE}
              tabIndex={row.id === handlers.tabbable ? 0 : -1}
              data-holder={holder}
              data-unchoosable={press.faded || undefined}
              {...dragMarks(handlers.drag, LIBRARY_TREE_SCOPE, row.id)}
              {...(row.kind === "folder" ? handlers.files(row.id) : handlers.files(holder, false))}
              aria-current={holds && row.id === handlers.opened ? "true" : undefined}
              aria-pressed={!holds && row.id === handlers.picked}
              onClick={press.onClick}
              onDoubleClick={press.onDoubleClick}
              onContextMenu={e => {
                if (row.id !== TRASH_ID && row.id !== UNREADABLE_ID) handlers.menu(e, row)
              }}
            >
              {row.id === TRASH_ID ? (
                <span className={styles.icon}>{TRASH}</span>
              ) : (
                <RowIcon row={row} className={styles.icon} open={open} />
              )}
              <OneLineText
                className={row.readable ? styles.label : `${styles.label} ${styles.unreadable}`}
                text={name}
              />
            </button>
          </div>
          {open && <TreeRows folder={row.id} depth={depth + 1} handlers={handlers} />}
        </li>
      )}
    </RowPressOf>
  )
}

function TreeRows({ folder, depth, handlers }: { folder: string; depth: number; handlers: Handlers }) {
  const rows = useRowsIn(folder)
  if (rows.length === 0) return null
  return (
    <ul className={styles.rows}>
      {rows.map(row => (
        <TreeNode key={row.id} row={row} holder={folder} depth={depth} handlers={handlers} />
      ))}
    </ul>
  )
}
