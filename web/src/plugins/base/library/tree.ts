// 書庫の画面のツリー: ツリーに出ている行・中を出せる行・今いる行・Tab で止まる行と、開いているフォルダ・パンくず・行へ移ったときの書庫の画面の値

import { NO_CONTENT, SHOWN_KINDS, type Shown } from "../../../core/annotation"
import { inBackyard } from "../../../core/entries"
import { type Folders, HOME_ID, TRASH_ID, UNREADABLE_ID } from "../../../core/folders"
import { inTrash, systemFolderOf } from "../../../core/folders-tree"
import { entriesIn } from "../utils/entries-in"
import { libraryShownOf } from "../utils/shown"
import { childrenOf, deskHolds, type LibraryRow, NO_TITLE, NO_TYPE } from "./library-rows"
import { parentRowOf } from "./shown-row-defs"
import { inShownBackyard, type LibraryShown, shownOver } from "./shown-rows"
import {
  deskBookRowId,
  deskPathOf,
  deskPlaceOf,
  deskRowId,
  deskRowOfReal,
  GONE,
  isDeskRow,
  realOf,
  workroomsFolderOf,
} from "./workdesk-rows"

// 書庫の画面で開いているフォルダ: 値 folder のフォルダが在ればそれ、無いか出さないシステムフォルダ（shown.hiddenFromVisitors）なら書庫ホーム。ゴミ箱の中のフォルダは開けないので、ゴミ箱。
// 読めない物のフォルダは、書庫の表に無くても開ける（ツリーに出していなくても、ツリーの下の「⚠ 読めない物」から開く）
// 作業机とその下の行は、その行が今在れば、それ。無くなっていれば、残っている一番近い上の行（作業机も無ければ、ワークルームのフォルダ）。
// 映していないバックヤードの中の物（ワークルームのフォルダの直下に映していた管理者のブックが、管理者を置いて作業机の下に移ったなど）は、それを映す作業机の下の行
export const openedFolderOf = (folders: Folders, folder: string, shown: LibraryShown): string =>
  isDeskRow(folder)
    ? openedDeskRow(folders, folder, shown.desks)
    : folder === UNREADABLE_ID
      ? UNREADABLE_ID
      : !folders[folder] || shown.hiddenFromVisitors.has(systemFolderOf(folders[folder]) ?? "")
        ? HOME_ID
        : inTrash(folders, folder)
          ? TRASH_ID
          : inBackyard(folders, folder) && !inShownBackyard(folders, folder, shown)
            ? (deskRowOfReal(shown.desks, folders, folder) ?? folder)
            : folder

// 中身の一覧に出すフォルダ: 映す行の一覧を出したままにしているシステムフォルダ listed（LIBRARY_LIST_KEPT。開けなくなっていれば出さない）か、開いているフォルダ
export function shownFolderOf(
  folders: Folders,
  folder: string,
  listed: string | undefined,
  shown: LibraryShown,
): string {
  return listed !== undefined && openedFolderOf(folders, listed, shown) === listed
    ? listed
    : openedFolderOf(folders, folder, shown)
}

// 開いているフォルダ opened の鳥レンジ表示対象（鳥の道具で囲んだ所の）: 作業机の下の行は実の物（書庫に無い作業机の行は folder）
export function openedShownOf(folders: Folders, opened: string, desks: LibraryShown["desks"]): Shown {
  const id = realOf(desks, folders, opened)
  const shown = libraryShownOf(folders, id)
  return shown !== NO_CONTENT ? shown : { kind: SHOWN_KINDS.folder, id }
}

function openedDeskRow(folders: Folders, folder: string, desks: LibraryShown["desks"]): string {
  const place = deskPlaceOf(desks, folders, folder)
  if (place === undefined || place === GONE) return workroomsFolderOf(folders) ?? HOME_ID
  if (deskHolds(folders, place)) return place.id
  return place.at === "entry" ? deskBookRowId(place.desk.room, place.which) : deskRowId(place.desk.room)
}

// ツリーで中を出しているフォルダ: 値 unfolded が無ければ、書庫ホームだけ
export const AT_FIRST: readonly string[] = [HOME_ID]

// パンくず: 一番上（書庫ホームかゴミ箱）からフォルダ folder までの、フォルダの id の列
// 作業机とその下の行なら、ワークルームのフォルダまでの道に、作業机からその行までを続ける。映したバックヤードの中の物なら、それを映すシステムフォルダを通る（shownOver）
export function pathTo(folders: Folders, folder: string, shown: LibraryShown): string[] {
  const place = deskPlaceOf(shown.desks, folders, folder)
  const rooms = place === undefined ? undefined : workroomsFolderOf(folders)
  if (place !== undefined && place !== GONE && rooms !== undefined)
    return [...pathTo(folders, rooms, shown), ...deskPathOf(folders, place)]
  return [
    ...shownOver(folders, folder, shown)
      .map(f => f.id)
      .reverse(),
    folder,
  ]
}

// 書庫の画面が、中身を並べて見せているフォルダ: 中身の一覧で開いているフォルダ opened（ゴミ箱を開いていればゴミ箱）と、ツリーで中を出しているフォルダ
// （unfolded のうち、上のフォルダが全部 unfolded に在る物。ゴミ箱の中は、ツリーに出さない）
// 作業机とその下の行は、実の物の id で答える（実の物の無い行は答えない）
export function shownFoldersOf(
  folders: Folders,
  opened: string,
  unfolded: readonly string[],
  shown: LibraryShown,
): string[] {
  const open = new Set(unfolded)
  const inTree = unfolded.filter(id =>
    isDeskRow(id)
      ? pathTo(folders, id, shown)
          .slice(0, -1)
          .every(f => open.has(f))
      : id !== TRASH_ID && folders[id] !== undefined && shownOver(folders, id, shown).every(f => open.has(f.id)),
  )
  return [...new Set([opened, ...inTree].map(id => realOf(shown.desks, folders, id)).filter(id => !isDeskRow(id)))]
}

// ツリーで中を出せる行か: 中へ入れる行で、ゴミ箱でない（ゴミ箱の中は、ツリーに出さない）。holds は、中へ入れる行か
export const unfoldable = (id: string, holds: boolean): boolean => holds && id !== TRASH_ID && id !== UNREADABLE_ID

// 行 row（holder はそれを持つフォルダ、holds は中へ入れる行か）へ移ったときの、書庫の画面の値: 中身の一覧に中身を出すフォルダ folder
// （中へ入れる行なら、その行。入れない行なら、それを持つフォルダ）、選ぶ行 picked（中へ入れない行だけ）、ツリーで中を出すフォルダ unfolded（その行までの道と、
// unfolds ならその行そのものを、今の now に足した物。足す物が無ければ now のまま）
export function arrivedAt(
  folders: Folders,
  row: { id: string; holder: string; holds: boolean },
  now: readonly string[],
  shown: LibraryShown,
  unfolds: boolean,
): { folder: string; picked: string | undefined; unfolded: readonly string[] } {
  const folder = row.holds ? row.id : row.holder
  const over = row.holds ? pathTo(folders, folder, shown).slice(0, -1) : pathTo(folders, folder, shown)
  // 映す行の子の行なら、それを持つ行の中も出す
  const parent = row.holds ? undefined : parentRowOf(shown.rows, row.id)
  const more = [...new Set([...over, ...(parent === undefined ? [] : [parent]), ...(unfolds ? [row.id] : [])])].filter(
    id => !now.includes(id),
  )
  return {
    folder,
    picked: row.holds ? undefined : row.id,
    unfolded: more.length === 0 ? now : [...now, ...more],
  }
}

// ツリーに出ている行 1 つ: holder は行を持つフォルダ（一番上の行は、自分）、holds は中へ入れる行か（フォルダ・ブック・バインダで、表に在る物）、
// unfolded は中を出しているか（中を出せない行: ページ・読めない物・ゴミ箱は NOT_UNFOLDABLE）
export interface TreeRow {
  id: string
  holder: string
  holds: boolean
  unfolded: boolean | typeof NOT_UNFOLDABLE
}
export const NOT_UNFOLDABLE = "not-unfoldable"

// ツリーの一番上に並ぶ行の id: 書庫ホームとゴミ箱と、読めない物のフォルダを出す設定 unreadableShown がオンなら読めない物のフォルダ
const TOP_IDS: readonly string[] = [HOME_ID, TRASH_ID]
const TOP_IDS_WITH_UNREADABLE: readonly string[] = [...TOP_IDS, UNREADABLE_ID]
const topIdsOf = (unreadableShown: boolean): readonly string[] => (unreadableShown ? TOP_IDS_WITH_UNREADABLE : TOP_IDS)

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
export const TOPS = topRowsOf(false)
export const TOPS_WITH_UNREADABLE = topRowsOf(true)

// ツリーに出ている行（上から順）: 一番上の行（topIdsOf）と、中を出しているフォルダ unfolded の下の行
// （ワークルームのフォルダの下は、作業机とその下の行。バックヤードを映すシステムフォルダの下は、そのバックヤードの中のブック。shown が映す物）
export function treeRowsOf(
  folders: Folders,
  unfolded: readonly string[],
  unreadableShown: boolean,
  shown: LibraryShown,
): TreeRow[] {
  const open = new Set(unfolded)
  // childRows は、中へは入らないが子の行を持つ映す行（ツリーでは開ける。子の行を持つフォルダは、その行を持つフォルダ）
  const under = (id: string, holder: string, holds: boolean, childRows = false): TreeRow[] => {
    if (!childRows && !unfoldable(id, holds)) return [{ id, holder, holds, unfolded: NOT_UNFOLDABLE }]
    if (!open.has(id)) return [{ id, holder, holds, unfolded: false }]
    const projected = childrenOf(folders, id, shown)
    const below = projected
      ? projected.map(c => ({ id: c.id, holds: c.holds, childRows: c.childRows === true }))
      : entriesIn(folders, id).map(r => ({
          id: r.id,
          holds: r.kind !== "page" && folders[r.id] !== undefined,
          childRows: false,
        }))
    const inner = childRows ? holder : id
    return [{ id, holder, holds, unfolded: true }, ...below.flatMap(c => under(c.id, inner, c.holds, c.childRows))]
  }
  // 一番上の行は、表に行が無くても（何も入れた事のないゴミ箱）、中へ入れる
  return topIdsOf(unreadableShown).flatMap(id => under(id, id, true))
}

// 行の並び ids のうち、Tab で止まる行: 止めたい行 want が並びに在ればそれ、無ければ fallback（言わなければ最初の行。並びが空なら undefined）
export function tabStopOf(ids: readonly string[], want: string | undefined, fallback = ids[0]): string | undefined {
  return want !== undefined && ids.includes(want) ? want : fallback
}

// ツリーで今いる行: 中へ入れない行（ページなど）を選んでいればその行、ほかは、中身の一覧に中身を出しているフォルダ opened
export function treeCurrentOf(
  folders: Folders,
  opened: string,
  picked: string | undefined,
  shown: LibraryShown,
): string {
  if (picked === undefined) return opened
  const place = deskPlaceOf(shown.desks, folders, picked)
  const holds = place === undefined ? folders[picked] !== undefined : place !== GONE && deskHolds(folders, place)
  return holds ? opened : picked
}
