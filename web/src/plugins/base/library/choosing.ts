// 書庫で参照エントリを置くために選んでいる間: 選んでいる物が続けられるか・行の扱い・行を選んだときに置く参照エントリ

import { placeOf } from "../../../core/entries"
import type { Folders } from "../../../core/folders"
import { holdsNewReference, referableIn, referableTarget } from "../../../core/references"
import type { ReferenceEntry } from "../../../core/schema/book"
import type { Workdesk } from "../participant/workdesks"
import { realOf } from "./workdesk-rows"

// 書庫で参照エントリを置くために選んでいる間の物: ブック book に置く参照エントリの指す先を選ぶ（referred。ページタブの＋の「参照…」から）か、of を指す参照エントリを置くブックを選ぶ（book。書庫の右クリックの「参照を置く…」から）
export type Choosing = { choose: "referred"; book: string } | { choose: "book"; of: ReferenceEntry["of"] }

// 選んでいる物 choosing が今も続けられるか（置く先のブック・指す先が、書庫の見える所に在る）。続けられなければ undefined（参照エントリを置くために選んでいない間と同じに扱う）
export function choosingNow(folders: Folders, choosing: Choosing | undefined): Choosing | undefined {
  if (choosing === undefined) return undefined
  if (choosing.choose === "referred") return holdsNewReference(folders, choosing.book) ? choosing : undefined
  return referableTarget(folders, choosing.of) ? choosing : undefined
}

// 選んでいる物 choosing での行 id の扱い: 選べるなら chosen に置き先と指す先。選べないとき、中へ入れる行なら enters（フォルダと、置く参照エントリを置くために選んでいるときのブック）。
// どちらでもない行は薄く描き、押しても何もしない
export function chooseLookOf(
  folders: Folders,
  choosing: Choosing,
  id: string,
  desks: readonly Workdesk[],
): { chosen: { book: string; of: ReferenceEntry["of"] } | undefined; enters: boolean } {
  const chosen = chosenBy(folders, choosing, id, desks)
  const kind = placeOf(folders, realOf(desks, folders, id))?.ref.kind
  return {
    chosen,
    enters: chosen === undefined && (kind === "folder" || (choosing.choose === "referred" && kind === "book")),
  }
}

// 選んでいる物 choosing で、行 id を選べるか（作業机の下の行は実の物で）。選べるなら、置く参照エントリの置き先と指す先
export function chosenBy(
  folders: Folders,
  choosing: Choosing,
  id: string,
  desks: readonly Workdesk[],
): { book: string; of: ReferenceEntry["of"] } | undefined {
  const real = realOf(desks, folders, id)
  const kind = placeOf(folders, real)?.ref.kind
  if (choosing.choose === "referred") {
    if (kind !== "page" && kind !== "binder") return undefined
    const of = { kind, id: real }
    return referableIn(folders, choosing.book, of) ? { book: choosing.book, of } : undefined
  }
  return kind === "book" && referableIn(folders, real, choosing.of) ? { book: real, of: choosing.of } : undefined
}
