// 書庫の画面で行へ移る所: 開いているフォルダ・選んでいる行・出したままの一覧・検索・ツリーで中を出しているフォルダと、それらを置き直す操作（どれも state.ts のプラグイン状態）。
// 押し直しを数える reveals を持つので、書庫の画面で 1 度だけ呼ぶ
import { useCallback, useState } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { TRASH_ID } from "../../../core/folders"
import {
  usePluginState,
  useReadPluginState,
  useResetPluginState,
  useSetPluginState,
} from "../../../ui/plugin-state-hooks"
import { useMatomezuState, useReadState } from "../../../ui/store-context"
import { kit } from "../kit"
import { holdsRows, type LibraryRow } from "./library-rows"
import type { FoundRow } from "./search"
import type { Arrival } from "./shown-list-rows"
import type { LibraryShown } from "./shown-rows"
import {
  FOLLOW_OFF,
  LIBRARY_FOLDER,
  LIBRARY_FOLLOW_OFF,
  LIBRARY_LIST_KEPT,
  LIBRARY_PICKED,
  LIBRARY_QUERY,
  LIBRARY_UNFOLDED,
} from "./state"
import { arrivedAt, openedFolderOf, shownFolderOf, unfoldable } from "./tree"

// libraryShown: フォルダの下に映す物
export function useLibraryArrival(libraryShown: LibraryShown) {
  const read = useReadState()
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
  const opened = useMatomezuState(s => openedFolderOf(s.folders, value, libraryShown))
  // 映す行の一覧を出したままにしているシステムフォルダ（LIBRARY_LIST_KEPT）と、中身の一覧に出すフォルダ
  const listedState = usePluginState(kit, LIBRARY_LIST_KEPT)
  const setListed = useSetPluginState(kit, LIBRARY_LIST_KEPT)
  const resetListed = useResetPluginState(kit, LIBRARY_LIST_KEPT)
  const listed = listedState === NO_STATE ? undefined : listedState
  const shownFolder = useMatomezuState(s => shownFolderOf(s.folders, value, listed, libraryShown))
  // 「検索」を押して探している言葉
  const queryState = usePluginState(kit, LIBRARY_QUERY)
  const query = queryState === NO_STATE ? undefined : queryState
  const setQuery = useSetPluginState(kit, LIBRARY_QUERY)
  const resetQuery = useResetPluginState(kit, LIBRARY_QUERY)
  const unfolded = usePluginState(kit, LIBRARY_UNFOLDED)
  const setUnfolded = useSetPluginState(kit, LIBRARY_UNFOLDED)
  const readUnfolded = useReadPluginState(kit, LIBRARY_UNFOLDED)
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
  // フォルダの中へ入る（ツリーのフォルダの行・パンくず）: 検索していればやめ、中身の一覧にその中身を出す
  const enter = (folder: string) => {
    if (query !== undefined) resetQuery()
    if (listed !== undefined) resetListed()
    arrive({ id: folder, holder: folder, holds: true }, unfoldable(folder, true))
  }
  // 検索の結果を押した回数: 同じ行を押し直しても、ツリーをその行まで送り直す
  const [reveals, setReveals] = useState(0)
  const reveal = (row: FoundRow) => {
    arrive({ id: row.id, holder: row.holder, holds: holdsRows(row) }, unfoldable(row.id, holdsRows(row)))
    setReveals(n => n + 1)
  }
  // 中身の代わりに出すビューの映す行の一覧（ShownRowsList）の行の扱い: 書庫の検索の結果と同じ。行を押してフォルダの木で移っても、一覧は出したまま
  const revealListed = (to: Arrival) => {
    if (listed !== shownFolder) setListed(shownFolder)
    arrive(to, unfoldable(to.id, to.holds))
    setReveals(n => n + 1)
  }
  return {
    opened,
    shownFolder,
    picked,
    setPicked,
    listed,
    query,
    unfolded,
    follows,
    reveals,
    enter,
    reveal,
    revealListed,
    // ツリーの行（中を出せない行）を押して移る
    pick: (row: LibraryRow, holder: string) =>
      arrive({ id: row.id, holder, holds: false }, unfoldable(row.id, holdsRows(row))),
    search: (words: string) => {
      setQuery(words)
      if (listed !== undefined) resetListed()
    },
    stopSearch: () => resetQuery(),
    toggleFollow: () => (follows ? setFollowOff(FOLLOW_OFF) : resetFollowOff()),
    toggleUnfolded: (id: string) =>
      setUnfolded(unfolded.includes(id) ? unfolded.filter(x => x !== id) : [...unfolded, id]),
    // ドラッグ中に、重ねたフォルダの中をツリーに出す
    unfold: (id: string) => {
      const now = readUnfolded()
      if (!now.includes(id) && read().folders[id] !== undefined && id !== TRASH_ID) setUnfolded([...now, id])
    },
  }
}
