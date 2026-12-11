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
import { NOTE } from "../note"
import { useAnchorRef, useScreenRegionRef, useScreenRootRegionRef } from "../stand/anchor-context"
import { AS_FALLBACK } from "../stand/anchor-table"
import { OneLineText } from "../text/OneLineText"
import { TextField } from "../text/TextField"
import { useBookAnnotationsOf } from "../utils/annotation-hooks"
import { IconButton } from "../utils/IconButton"
import { SplitHandle } from "../utils/SplitHandle"
import { Tip } from "../utils/Tip"
import { ChooseBand } from "./ChooseBand"
import {
  LIBRARY_ADD_PAGE_MENU,
  LIBRARY_ENTRY_CONTEXT,
  LIBRARY_FOLDER_CONTEXT,
  LIBRARY_REFERENCE_CONTEXT,
} from "./commands"
import { holderForNewPage } from "./entries"
import { LIBRARY_BOOK_NEW, LIBRARY_FOLDER_NEW, LIBRARY_PAGE_NEW } from "./entry-commands"
import { FoundView } from "./FoundView"
import { type LibraryFileDrop, useLibraryFileDrop } from "./file-drop"
import { SYSTEM_FOLDER_VIEW } from "./folder-view"
import { HistoryButtons } from "./HistoryButtons"
import {
  NO_BOOK_SCREEN,
  useChoosing,
  useKeepFocusIn,
  useLibraryRows,
  useLibraryShown,
  useNameOf,
  useNotedBookOf,
  useOpenedToReveal,
} from "./hooks"
import { CHEVRON, RevealIcon, RowIcon, TRASH } from "./icons"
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
import { LIBRARY_ENTRY_OPEN } from "./open-commands"
import { folderTitleOf } from "./open-target"
import { RowPressOf } from "./RowPress"
import { usePickRows } from "./RowTable"
import { followedAt, openedKeyOf, revealedOf } from "./reveal-opened"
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
  openedFolderOf,
  openedShownOf,
  pathTo,
  shownFolderOf,
  tabStopOf,
  topIdsOf,
  treeCurrentOf,
  treeRowsOf,
  unfoldable,
} from "./tree"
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
  // 書庫の画面を名乗る（コントロールセンターの中に描いても、囲んだ所は書庫のスクリーンの物）。鳥レンジ表示対象は開いているフォルダ
  // フォルダの木と中身の並びはそれぞれスクロールするので、画面区画を名乗る（鳥の道具で囲んだ所が行と一緒に動く）
  const treeRegion = useScreenRegionRef(kit.name("library-tree"))
  const contentsRegion = useScreenRegionRef(kit.name("library-contents"))
  const screenRef = useScreenRootRegionRef(
    { kind: "screen", id: LIBRARY_SCREEN.id },
    { name: kit.name("library-view"), content: openedShown },
  )
  // 開いているシステムフォルダの、中身の代わりに出すビュー（folder-view.tsx。無ければ NO_KIND_VIEW）
  const openedMark = useMatomezuState(s => systemFolderOf(s.folders[shownFolder]))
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
  const contentsRef = useCallback(
    (el: HTMLUListElement | null) => {
      listRef(el)
      if (!el) return undefined
      // 外す関数を返すと、外すときに null で呼ばれないので、ここで外す
      const leave = contentsRegion(el)
      return () => {
        leave?.()
        listRef(null)
      }
    },
    [listRef, contentsRegion],
  )

  // 新しいブック・フォルダを作る先（開いているのがブック・バインダなら、それを入れているフォルダ。ゴミ箱なら無い）
  // 作業机とその下では、ワークルームのフォルダが作る先（作れないので、ボタンは押せない）
  const pageInto = useMatomezuState(s => holderForNewPage(s.folders, createdIn(s.folders, shownFolder)))
  const bookNew = useCommand(LIBRARY_BOOK_NEW.id, { folder: shownFolder })
  const folderNew = useCommand(LIBRARY_FOLDER_NEW.id, { folder: shownFolder })
  const pageNew = useCommand(LIBRARY_PAGE_NEW.id, { folder: shownFolder })
  const addPageMenu = useToggledMenu(LIBRARY_ADD_PAGE_MENU)
  const addPage = useRef<HTMLSpanElement>(null)
  const unfolded = usePluginState(kit, LIBRARY_UNFOLDED)
  const setUnfolded = useSetPluginState(kit, LIBRARY_UNFOLDED)
  const readUnfolded = useReadPluginState(kit, LIBRARY_UNFOLDED)
  const shown = new Set(unfolded)
  // ツリーで追うか（⇄ のボタン。既定は追う）
  const follows = usePluginState(kit, LIBRARY_FOLLOW_OFF) !== FOLLOW_OFF
  const setFollowOff = useSetPluginState(kit, LIBRARY_FOLLOW_OFF)
  const resetFollowOff = useResetPluginState(kit, LIBRARY_FOLLOW_OFF)
  // 行へ移る: 開くフォルダ・選ぶ行・ツリーで中を出すフォルダを置き直す。追う間は、中を出せる行（opens）ならその行の中もツリーに出す
  const arrive = (row: { id: string; holder: string; holds: boolean }, opens: boolean) => {
    const next = followedAt(read().folders, row, unfolded, libraryShown, follows && opens)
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
  // 追う間は、ブックスクリーンの今のステージで開いている物が変わるたびに（追い始めたとき・書庫を出したときも）、その行までツリーを開き足し、その行が見える所までツリーを送る
  // （ほかのフォルダは開いたまま。開くフォルダ・選ぶ行・焦点は変えない）。合わせるのは、上下に並んだブックスクリーンがあればその物、無ければいちばん最近カレントにしたブックスクリーンの物。
  // ブックスクリーンが 1 枚も無い・何も開いていない・行が書庫に無い物（ゴミ箱の中など）を開いている間は、何もしない
  const openedToReveal = useOpenedToReveal()
  const openedKey = openedToReveal === NO_BOOK_SCREEN ? undefined : openedKeyOf(openedToReveal)
  const followed = useRef<string | undefined>(undefined)
  // ツリーを送る先の、開いている物の行（追ったとき。描き直したあとで送る）
  const [followedRow, setFollowedRow] = useState<{ id: string } | undefined>(undefined)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開いている物が変わったとき・追い始めたときだけ追う（ほかの値が変わっても追い直さない）
  useEffect(() => {
    if (!follows) {
      followed.current = undefined
      return
    }
    if (openedKey === undefined || openedKey === followed.current || openedToReveal === NO_BOOK_SCREEN) return
    followed.current = openedKey
    const now = readUnfolded()
    const next = revealedOf(read().folders, openedToReveal, libraryShown, now)
    if (next === undefined) return
    if (next.unfolded !== now) setUnfolded([...next.unfolded])
    setFollowedRow({ id: next.row })
  }, [follows, openedKey])
  useEffect(() => {
    if (followedRow === undefined) return
    root.current
      ?.querySelector<HTMLElement>(
        `[data-library-row="${CSS.escape(followedRow.id)}"][data-key-scope="${LIBRARY_TREE_SCOPE}"]`,
      )
      ?.scrollIntoView({ block: "nearest" })
  }, [followedRow])
  // 追う間は、中身の一覧で選んだ行（押した・矢印で動かした）が中を出せる行なら、その行までの道とその行の中をツリーに出す（ほかのフォルダは開いたまま）
  // biome-ignore lint/correctness/useExhaustiveDependencies: 選んだ行が変わったとき・追い始めたときだけ開き足す（行の中身が変わっても開き直さない）
  useEffect(() => {
    if (!follows || picked === undefined) return
    const row = rows.find(r => r.id === picked)
    if (row === undefined || !unfoldable(row.id, holdsRows(row))) return
    const now = readUnfolded()
    const next = followedAt(read().folders, { id: row.id, holder: opened, holds: false }, now, libraryShown, true)
    if (next.unfolded !== now) setUnfolded([...next.unfolded])
  }, [follows, picked, opened])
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
    pick: (row, holder) => arrive({ id: row.id, holder, holds: false }, unfoldable(row.id, holdsRows(row))),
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
  }, [current, reveals])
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
                else {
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
                      aria-current={id === shownFolder ? "true" : undefined}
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

// ドラッグ中の行の印: 掴んだ行（data-dragging）と、落とす所の行（data-drop に、中へ・前・後ろ）
const dragMarks = (drag: LibraryDrag | null, zone: string, row: string) => ({
  "data-dragging": drag?.id === row ? true : undefined,
  "data-drop": drag?.aim?.zone === zone && drag.aim.row === row ? drag.aim.where : undefined,
})

// ツリーの本の行の角の印: その本に伝言が在れば出す
function BookNoteDot({ book }: { book: string }) {
  const t = useMessages(kit)
  const notes = useBookAnnotationsOf(book, NOTE.id)
  if (notes.length === 0) return null
  return <span className={styles.noteDot} role="img" aria-label={t("Has notes")} />
}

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
  // 伝言などを付けられる本の行は、その実の本を名指すアンカー（鳥の道具で押すと、伝言はその本に付く）
  const anchor = useAnchorRef()
  const noted = useNotedBookOf()(row.id)
  // システムフォルダの下に映す行は、選ぶ・開く・消す（Delete）だけ（動かす・ファイルを落とす・右クリックのメニューは無い）
  const shownRow = row.kind === "shownRow"
  return (
    <RowPressOf row={row} click={onClick} open={onOpen}>
      {press => (
        <li>
          {press.bubble}
          <button
            ref={noted === undefined ? undefined : anchor(noted, { book: noted })}
            type="button"
            className={styles.entry}
            {...marks}
            data-holder={holder}
            data-reference={row.kind === "reference" ? "" : undefined}
            data-unchoosable={press.faded || undefined}
            data-shown-row={shownRow || undefined}
            {...(shownRow ? {} : dragMarks(drag, LIBRARY_CONTENTS_SCOPE, row.id))}
            {...(shownRow ? {} : row.kind === "folder" ? files(row.id) : files(holder, false))}
            onClick={press.onClick}
            onDoubleClick={press.onDoubleClick}
            onContextMenu={shownRow ? undefined : onMenu}
          >
            <RowIcon row={row} className={styles.bigIcon} />
            <span className={row.readable && !row.away ? styles.caption : `${styles.caption} ${styles.unreadable}`}>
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
  const unfolds = unfoldable(row.id, holds) || row.childRows === true
  const open = unfolds && handlers.shown.has(row.id)
  // システムフォルダの下に映す行は、選ぶ・開く・消す（Delete）だけ（動かす・ファイルを落とす・右クリックのメニューは無い）
  const shownRow = row.kind === "shownRow"
  // 伝言などを付けられる本の行は、その実の本を名指す代わりのアンカー（押せば付く。中身の並びに同じ本が在れば、伝言はそちらのそばに出す）
  const anchor = useAnchorRef()
  const noted = useNotedBookOf()(row.id)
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
              ref={noted === undefined ? undefined : anchor(noted, { book: noted }, AS_FALLBACK)}
              type="button"
              className={styles.name}
              data-library-row={row.id}
              data-key-scope={LIBRARY_TREE_SCOPE}
              tabIndex={row.id === handlers.tabbable ? 0 : -1}
              data-holder={holder}
              data-unchoosable={press.faded || undefined}
              data-shown-row={shownRow || undefined}
              {...(shownRow ? {} : dragMarks(handlers.drag, LIBRARY_TREE_SCOPE, row.id))}
              {...(shownRow ? {} : row.kind === "folder" ? handlers.files(row.id) : handlers.files(holder, false))}
              aria-current={holds && row.id === handlers.opened ? "true" : undefined}
              aria-pressed={!holds && row.id === handlers.picked}
              onClick={press.onClick}
              onDoubleClick={press.onDoubleClick}
              onContextMenu={e => {
                if (!shownRow && row.id !== TRASH_ID && row.id !== UNREADABLE_ID) handlers.menu(e, row)
              }}
            >
              {row.id === TRASH_ID ? (
                <span className={styles.icon}>{TRASH}</span>
              ) : (
                <RowIcon row={row} className={styles.icon} open={open} />
              )}
              <OneLineText
                className={row.readable && !row.away ? styles.label : `${styles.label} ${styles.unreadable}`}
                text={name}
              />
              {noted !== undefined && <BookNoteDot book={noted} />}
            </button>
          </div>
          {open && (
            <TreeRows
              folder={row.id}
              holder={row.childRows === true ? holder : row.id}
              depth={depth + 1}
              handlers={handlers}
            />
          )}
        </li>
      )}
    </RowPressOf>
  )
}

// folder の中の行（holder は行を持つフォルダ。子の行を持つ映す行の下では、その行を持つフォルダ）
function TreeRows({
  folder,
  holder,
  depth,
  handlers,
}: {
  folder: string
  holder: string
  depth: number
  handlers: Handlers
}) {
  const rows = useRowsIn(folder)
  if (rows.length === 0) return null
  return (
    <ul className={styles.rows}>
      {rows.map(row => (
        <TreeNode key={row.id} row={row} holder={holder} depth={depth} handlers={handlers} />
      ))}
    </ul>
  )
}
