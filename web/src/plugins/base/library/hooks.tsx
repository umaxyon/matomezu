// 書庫の画面のビューが共に使うフック: 書庫の表から出した行を同じ値のまま保つ・行の名前・焦点を中に保つ

import { type RefObject, useCallback, useEffect, useRef } from "react"
import { isVisitor } from "../../../core/actor"
import { annotatableIn } from "../../../core/book-annotation"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { EntryKind } from "../../../core/entries"
import { backyardEntryOf } from "../../../core/entries"
import { type Naming, namingOf } from "../../../core/entry-titles"
import { HOME_ID, type Library, TRASH_ID, UNREADABLE_ID } from "../../../core/folders"
import type { IfOff, Purged, UnreadableNotice } from "../../../core/library-settle"
import { splitId } from "../../../core/names"
import type { PageUsers } from "../../../core/page-users"
import { sameData } from "../../../core/same"
import { NO_STAGE, type NOTHING_OPENED, type Opened } from "../../../core/stage"
import { recentBookScreen, stageIn, stageListOf } from "../../../core/window"
import type { MatomezuState } from "../../../store/state"
import { useMessages, useT } from "../../../ui/i18n"
import { usePluginState } from "../../../ui/plugin-state-hooks"
import { useScreenIdHere } from "../../../ui/screen-context"
import { useActor, useCatalog, useInstance, useMatomezuState, useReadState } from "../../../ui/store-context"
import { useCoreCatalog } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { duplicatesPages } from "../pages/page-duplicate"
import type { Workdesk } from "../participant/workdesks"
import { useAddedPluginTitle } from "../settings/hooks"
import { inTextAssist } from "../utils/text-assist-area"
import { stageAboveLower } from "../window/lower-row"
import { type Choosing, chooseLookOf, choosingNow } from "./choosing"
import { type LibraryRow, NO_TITLE, rowsIn } from "./library-rows"
import { type ShownRows, shownRowsIn } from "./shown-row-defs"
import { type LibraryShown, libraryShownFrom, NOTHING_SHOWN } from "./shown-rows"
import { LIBRARY_CHOOSING } from "./state"
import { realOf, workdesksIn } from "./workdesk-rows"

// 書庫の表から rowsOf で出した行（名前は、利用者の設定の言語で引く naming で引く。読めない物のフォルダの直下の物 unreadableFolder と、配布元の登録が無くて書庫に出さない物 catalogHidden と、レコード records と、フォルダの下に映す物 shown も読める）。
// 表と設定と読めない物のフォルダと書庫に出さない物とレコードと映す物が変わっても、行の中身が同じなら同じ値のまま（ページの中身が変わるたびに描き直さない）。
// key は、rowsOf が何の行を出すかを分ける値（フォルダの id など。変わったら出し直す）
export function useLibraryRows<R>(
  key: string,
  rowsOf: (
    library: Library & Pick<MatomezuState, "unreadableFolder" | "catalogHidden" | "records">,
    naming: Naming,
    shown: LibraryShown,
  ) => readonly R[],
): readonly R[] {
  const catalog = useCatalog().core
  const shown = useLibraryShown()
  const kept = useRef<{
    key: string
    pages: unknown
    folders: unknown
    settings: unknown
    unreadableFolder: unknown
    catalogHidden: unknown
    records: unknown
    shown: unknown
    rows: readonly R[]
  } | null>(null)
  return useMatomezuState(s => {
    const was = kept.current?.key === key ? kept.current : null
    if (
      was &&
      was.pages === s.pages &&
      was.folders === s.folders &&
      was.settings === s.settings &&
      was.unreadableFolder === s.unreadableFolder &&
      was.catalogHidden === s.catalogHidden &&
      was.records === s.records &&
      was.shown === shown
    )
      return was.rows
    const next = rowsOf(s, namingOf(catalog, s.settings), shown)
    const rows = was && sameData(was.rows, next) ? was.rows : next
    kept.current = {
      key,
      pages: s.pages,
      folders: s.folders,
      settings: s.settings,
      unreadableFolder: s.unreadableFolder,
      catalogHidden: s.catalogHidden,
      records: s.records,
      shown,
      rows,
    }
    return rows
  })
}

// この書庫の画面で選んでいる物（選んでいない・続けられなければ undefined）
export function useChoosing(): Choosing | undefined {
  const now = usePluginState(kit, LIBRARY_CHOOSING)
  return useMatomezuState(s =>
    choosingNow(s.folders, s.window.screens.flatMap(stageListOf), now === NO_STATE ? undefined : now),
  )
}

// 書庫で選んでいる間の、行 row の選ばれ方: 選べるか（chosen）と、薄く描くか（faded。選べず、中へも入らない行。置く参照エントリの指す先を選ぶ間はブックとフォルダ、
// 置くブックを選ぶ間とコマンドに渡すページを選ぶ間はフォルダが中へ入る）。選んでいなければ undefined
export function useChooseOf(
  row: Pick<LibraryRow, "id" | "kind">,
): { choosing: Choosing; chosen: boolean; faded: boolean } | undefined {
  const choosing = useChoosing()
  const shown = useLibraryShown()
  const catalog = useCoreCatalog()
  const look = useMatomezuState(s => {
    if (choosing === undefined) return 0
    const { chosen, enters } = chooseLookOf(
      s.folders,
      choosing,
      row.id,
      shown,
      page => s.pages[page]?.type,
      type => duplicatesPages(catalog, type),
    )
    return chosen ? 1 : enters ? 2 : 3
  })
  if (choosing === undefined) return undefined
  return { choosing, chosen: look === 1, faded: look === 3 }
}

// フォルダの下に映す物: 作業机（ワークルームのフォルダの下）と、システムフォルダの下に映すバックヤードと、shownRows の行（名前も引く）。中身が同じなら同じ値のまま
export function useLibraryShown(): LibraryShown {
  const catalog = useCatalog().core
  const naming = useReadNaming()
  const visitor = isVisitor(useActor())
  return useMatomezuState(s => {
    const desks = keptDesks(workdesksIn(catalog, s))
    const records = keptRows(shownRowsIn(catalog, s, naming()))
    // 同じ作業机と映す行と機能台帳なら、libraryShownFrom は同じ値を返す
    return libraryShownFrom(catalog, desks, records, visitor)
  })
}

// 作り直したが中身の同じ作業机・映す行を、前に返した物にそろえる（workdesksIn・shownRowsIn は、レコードが変わるたびに作り直す）。
// 書庫の行ごとに useLibraryShown を読むので、作り直した物 1 つにつき 1 度だけ比べる
function keptOf<T>(same: (a: T, b: T) => boolean): (made: T) => T {
  let last: { made: T; kept: T } | null = null
  return made => {
    if (last?.made === made) return last.kept
    const kept = last && same(last.kept, made) ? last.kept : made
    last = { made, kept }
    return kept
  }
}
const keptDesks = keptOf<readonly Workdesk[]>(sameData)
const keptRows = keptOf<ShownRows>((a, b) => sameData([...a], [...b]))

// 行 id が伝言などを付けるブックかブックの外のバインダの、実の id を引く関数（作業机の下の行は実の物の id。付けられない行は undefined）。
// 書庫の行は、これが答えた id を名指すアンカーを付ける（鳥ツールで押すと、伝言はその本に付く）
export function useNotedBookOf(): (id: string) => string | undefined {
  const { desks } = useLibraryShown()
  const folders = useMatomezuState(s => s.folders)
  return useCallback(
    (id: string) => {
      const real = realOf(desks, folders, id)
      return annotatableIn(folders, real) ? real : undefined
    },
    [desks, folders],
  )
}

// 今の書庫の名前を引く決まり（利用者の設定の言語）を、呼んだときに読む関数
export function useReadNaming(): () => Naming {
  const catalog = useCatalog().core
  const read = useReadState()
  return () => namingOf(catalog, read().settings)
}

// フォルダの直下のエントリ 1 つ: id・種類・名前（名前の無い物は空の文字列）
export interface FolderEntry {
  id: string
  kind: EntryKind
  name: string
}

// フォルダ folder の直下の行
export const useRowsIn = (folder: string): readonly LibraryRow[] =>
  useLibraryRows(folder, (s, naming, shown) => rowsIn(s, folder, naming, shown))

// フォルダが無いときの値（useFolderEntries）
export const NO_FOLDER = "none"

// フォルダ folder（書庫ホーム・ゴミ箱・フォルダ・ブック・バインダ）の直下のエントリ（並びの順。フォルダの中を問うので、作業机と参照エントリは出さない）。フォルダが無ければ NO_FOLDER
export function useFolderEntries(folder: string): readonly FolderEntry[] | typeof NO_FOLDER {
  const entries = useLibraryRows(folder, (s, naming) =>
    rowsIn(s, folder, naming, NOTHING_SHOWN).flatMap((r): FolderEntry[] =>
      r.kind === "reference" || r.kind === "shownRow" ? [] : [{ id: r.id, kind: r.kind, name: r.title }],
    ),
  )
  return useMatomezuState(s => s.folders[folder] !== undefined) ? entries : NO_FOLDER
}

// 行の名前: 書庫ホームとゴミ箱と読めない物のフォルダは画面の言葉、ブックごと読めないブックは読めない訳に残った名前、名前の無い物は id を添える
export function useNameOf(): (row: Pick<LibraryRow, "id" | "title"> & { kind?: LibraryRow["kind"] }) => string {
  const t = useMessages(kit)
  const tr = useT()
  const catalog = useCatalog().core
  const addedTitle = useAddedPluginTitle()
  const folders = useMatomezuState(s => s.folders)
  const unreadable = useMatomezuState(s => s.unreadable)
  return row => {
    if (row.id === HOME_ID) return t("Library")
    if (row.id === TRASH_ID) return t("Trash")
    if (row.id === UNREADABLE_ID) return t("Unreadable")
    if (row.title !== NO_TITLE) {
      if (row.kind === "book") {
        const e = backyardEntryOf(folders, row.id)
        const label = e && catalog.backyards.get(e.backyard)?.providerLabel
        if (e && label) {
          const provider = splitId(e.workKey.id).owner
          if (provider && !catalog.builtinPlugins.has(provider))
            return `${row.title}　${tr(label, { plugin: addedTitle(provider) ?? provider })}`
        }
      }
      return row.title
    }
    // 指す先の行が無い参照エントリ（ページタブと同じ）
    if (row.kind === "reference") return t("No Data")
    // ブックごと読めないブックは書庫の表に行が無いので、読めない訳（warning）に残った名前
    const title = unreadable.find(w => w.params.book === row.id)?.params.title
    return title !== undefined && title !== NO_TITLE ? title : t("Untitled ({id})", { id: row.id })
  }
}

// 要素 root の中に焦点があるうちに、焦点のある要素が消えたら（行えて行が消えた・元に戻すで行が消えた、など）、焦点を root に置き直す
// （焦点が body に落ちると、root が名乗るキーの範囲のキーが効かなくなるため）。利用者が root の外へ焦点を移したら、置き直さない。
// ダイアログと右クリックのメニューは、root から開いて閉じれば root へ戻る物なので、その中を押しても外へ移したと見ず、閉じて焦点が body に落ちたら置き直す
// （開いた行がその間に消えていると、ダイアログが閉じて戻す先が無い）
export function useKeepFocusIn(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = root.current
    if (!el) return
    let inside = el.contains(document.activeElement)
    const onIn = () => {
      inside = true
    }
    // 中の要素が消えたときは、行き先の無い focusout が来るか、何も来ない。行き先が外の要素（ダイアログ・メニューを除く）のときだけ、外へ移したと見る
    const overlay = (n: Node) => n instanceof Element && (n.closest("dialog, [role=menu]") !== null || inTextAssist(n))
    const onOut = (e: FocusEvent) => {
      const to = e.relatedTarget
      if (to instanceof Node && !el.contains(to) && !overlay(to)) inside = false
    }
    const onPress = (e: PointerEvent) => {
      if (e.target instanceof Node && !el.contains(e.target) && !overlay(e.target)) inside = false
    }
    const refocus = () => {
      if (inside && (document.activeElement === document.body || document.activeElement === null)) el.focus()
    }
    const seen = new MutationObserver(refocus)
    // ダイアログの close は泡立たないので、捕まえる側で受ける。閉じたあとに焦点が戻る先が決まってから見る
    const onClose = () => setTimeout(refocus)
    el.addEventListener("focusin", onIn)
    el.addEventListener("focusout", onOut)
    document.addEventListener("pointerdown", onPress, true)
    document.addEventListener("close", onClose, true)
    seen.observe(el, { childList: true, subtree: true })
    return () => {
      el.removeEventListener("focusin", onIn)
      el.removeEventListener("focusout", onOut)
      document.removeEventListener("pointerdown", onPress, true)
      document.removeEventListener("close", onClose, true)
      seen.disconnect()
    }
  }, [root])
}

// 押した所が行の外か（何も無い所を押して選んでいる行を外すときに使う。選んだ行に出すボタンの並びは、行の内側）
export const outsideRow = (target: EventTarget): boolean =>
  target instanceof Element && target.closest("[data-library-row], [data-library-row-actions]") === null

// 追加プラグイン ids を無効にしたら読めない物のフォルダへ移る物を、ホストに書かずに数えてもらう（ホストが無いか、頼めなければ投げる）
export function useMovedIfOff(): (ids: readonly string[]) => Promise<IfOff> {
  return useInstance().movedIfOff
}

// ページ ids のそれぞれを使っている見える所のページを、ホストに引いてもらう（ホストが無いか、頼めなければ投げる）
export function usePageUsers(): (ids: readonly string[]) => Promise<PageUsers> {
  return useInstance().pageUsers
}

// 読めない物のフォルダの直下の物 id を完全に消すのをホストに頼む（ホストが無いか、頼めなければ投げる）
export function usePurgeUnreadable(): (id: string) => Promise<Purged> {
  return useInstance().purgeUnreadable
}

// 窓を開く前に知らされた、読めない物のフォルダへ移った・戻った物（画面の入口がインスタンスに渡したもの。無ければ undefined）
export const useUnreadableNotice = (): UnreadableNotice | undefined => useInstance().unreadableNotice

// 書庫の画面が「開いている所をツリーで示す」ときに合わせる、ブックスクリーンの今のステージの id: 描いている書庫のスクリーンと上下に並んだブックスクリーンが
// あればその今のステージ、無ければ（窓いっぱいの書庫・コントロールセンターの中に描く書庫の画面）いちばん最近カレントにしたブックスクリーンの今のステージ。ブックスクリーンが 1 枚も無ければ NO_STAGE
export function useStageToReveal(): string | typeof NO_STAGE {
  const here = useScreenIdHere()
  return useMatomezuState(s => {
    const below =
      here === undefined
        ? NO_STAGE
        : stageAboveLower(
            s.window.screens.map(sc => ({ id: sc.id, currentStage: sc.stages?.current ?? NO_STAGE })),
            s.window.arrangementValue,
            here,
          )
    return below !== NO_STAGE ? below : (recentBookScreen(s.window)?.stages.current ?? NO_STAGE)
  })
}

// ステージ stage で開いている物（ステージが無ければ NO_BOOK_SCREEN）
export const NO_BOOK_SCREEN = "no-book-screen"
export const useOpenedOn = (stage: string | typeof NO_STAGE): Opened | typeof NOTHING_OPENED | typeof NO_BOOK_SCREEN =>
  useMatomezuState(s => (stage === NO_STAGE ? NO_BOOK_SCREEN : (stageIn(s.window, stage)?.opened ?? NO_BOOK_SCREEN)))
