// ツリーで追う: 書庫で選んだ行（選んでいなければ、開いているフォルダの行）と、ブックスクリーンの今のステージで開いている物（ブック・ページ・バインダ・参照エントリ）の行まで、ツリーを開き足す
// （その行までの道と、中を出せる行ならその行も。ほかのフォルダは開いたまま）。中身の一覧にはその行を持つフォルダを出し、その行を選ぶ（中へ入れる行なら、その中身を出す）

import type { Folders } from "../../../core/folders"
import { foldersOver } from "../../../core/folders-tree"
import { NOTHING_OPENED, type Opened } from "../../../core/stage"
import { entryPlaceOf, NO_LIBRARY_PLACE } from "./open-target"
import type { LibraryShown } from "./shown-rows"
import { arrivedAt, unfoldable } from "./tree"
import { deskEntryRowId, deskPlaceOf, GONE, realOf } from "./workdesk-rows"

// 開いている物の、ツリーの行 1 つ: id は行の id（作業机の下なら作業机の行の id）、holder はそれを持つ行、holds は中へ入れる行か
interface OpenedRow {
  id: string
  holder: string
  holds: boolean
}

// 開いている物 opened の中で、行を示す物の実の id（ブックだけを開いていれば undefined で、ブックの行）
function innerOf(opened: Opened): string | undefined {
  switch (opened.kind) {
    case "page":
      return opened.page
    case "binder":
      return opened.binder
    case "reference":
      return opened.reference
    case "none":
      return undefined
  }
}

// 開いている物 opened の、ツリーの行。書庫の上に置き場所の無い物（ゴミ箱の中・映していないバックヤードの中など。entryPlaceOf）と、何も開いていなければ undefined
export function openedRowOf(
  folders: Folders,
  opened: Opened | typeof NOTHING_OPENED,
  shown: LibraryShown,
): OpenedRow | undefined {
  if (opened === NOTHING_OPENED) return undefined
  const entry = opened.outermost.id
  const place = entryPlaceOf(folders, entry, () => shown)
  if (place === NO_LIBRARY_PLACE) return undefined
  const top: OpenedRow = {
    id: place.picked,
    holder: place.folder,
    holds: folders[realOf(shown.desks, folders, place.picked)] !== undefined,
  }
  const inner = innerOf(opened)
  if (inner === undefined || inner === place.picked) return top
  // ステージエントリから inner までの間のフォルダ（バインダ。近い順）。ステージエントリの中に見つからなければ、ステージエントリの行
  const over = foldersOver(folders, inner).map(f => f.id)
  const at = over.indexOf(entry)
  if (at < 0) return top
  // ブックの外のページを開いていて、置き場所がそれを入れているバインダの行（entryPlaceOf）なら、そのバインダの下
  const between = over.slice(0, at).filter(id => id !== place.picked)
  // 作業机の下のブックなら、中の物の行の id は作業机ごとに作る
  const desk = deskPlaceOf(shown.desks, folders, place.picked)
  const rowOf =
    desk === undefined || desk === GONE || desk.at === "desk"
      ? (id: string) => id
      : (id: string) => deskEntryRowId(desk.desk.room, id, desk.which)
  const near = between[0]
  return {
    id: rowOf(inner),
    holder: near === undefined ? place.picked : rowOf(near),
    holds: folders[inner] !== undefined,
  }
}

// 開いている物 opened を追ったときのツリー: 送る行 row と、ツリーで中を出すフォルダ unfolded（now に、その行までの道と、中を出せる行ならその行を足した物。
// 足す物が無ければ now のまま）。開くフォルダと選ぶ行は変えない（ブラウザの履歴を積まないため）。行が無ければ undefined
export function revealedOf(
  folders: Folders,
  opened: Opened | typeof NOTHING_OPENED,
  shown: LibraryShown,
  now: readonly string[],
): { row: string; unfolded: readonly string[] } | undefined {
  const row = openedRowOf(folders, opened, shown)
  if (row === undefined) return undefined
  // 行を持つ行までの道（行が中を出せる行なら、その行も）を開く
  const next = arrivedAt(folders, { ...row, holds: false }, now, shown, unfoldable(row.id, row.holds))
  return { row: row.id, unfolded: next.unfolded }
}

// 開いている物 opened を見分ける文字（変わったときだけ追うため。何も開いていなければ undefined）
export function openedKeyOf(opened: Opened | typeof NOTHING_OPENED): string | undefined {
  if (opened === NOTHING_OPENED) return undefined
  return `${opened.outermost.kind}:${opened.outermost.id}:${innerOf(opened) ?? ""}`
}

// 書庫の画面で見ている所を追ったときの、ツリーで中を出すフォルダ: now に、選んでいる行 picked（opened が持つ行。無ければ、中身の一覧に中身を出しているフォルダ opened の行）までの道を足した物。
// 選んでいる行が中を出せる行（holds）なら、その行の中も出す。足す物が無ければ now のまま。中をツリーに出さないフォルダ（ゴミ箱・読めない物）を開いていれば、now のまま
export function viewedUnfoldedOf(
  folders: Folders,
  viewed: { opened: string; picked: { id: string; holds: boolean } | undefined },
  shown: LibraryShown,
  now: readonly string[],
): readonly string[] {
  const { opened, picked } = viewed
  if (!unfoldable(opened, true)) return now
  if (picked === undefined)
    return arrivedAt(folders, { id: opened, holder: opened, holds: true }, now, shown, false).unfolded
  const row = { id: picked.id, holder: opened, holds: false }
  return arrivedAt(folders, row, now, shown, unfoldable(picked.id, picked.holds)).unfolded
}
