// 書庫の画面の検索: 名前に言葉 query を含む物（フォルダ・ブック・バインダ・ページ）を、書庫ホームから下へ並びの順に探す。ゴミ箱の物は出ない

import { type Naming, titleOf } from "../../../core/entry-titles"
import { HOME_ID, type Library } from "../../../core/folders"
import { type LibraryRow, NO_TITLE, rowsIn } from "./library-rows"
import type { LibraryShown } from "./shown-rows"

// 見つかった行 1 つ: 行と、それを持つフォルダ holder（子の行を持つ映す行の下の行は、その行を持つフォルダ）と、置き場所 place（書庫ホームの下から holder までのフォルダの名前。書庫ホームの直下なら空。名前の無い物は NO_TITLE）
export interface FoundRow extends LibraryRow {
  holder: string
  place: readonly string[]
}

// 探す言葉（前後の空白を除く。大文字と小文字は分けない）。空なら、探さない
export const searchWord = (query: string | undefined): string => (query ?? "").trim().toLocaleLowerCase()
export const NO_SEARCH = ""

const NOTHING: readonly FoundRow[] = []

// 探すのは、書庫の表の並びと、shown が映す物の中の物。作業机の下（ワーカーブック）は、同じブックが 2 つの作業机に出うるので、
// 作業机を映さない shown（libraryShownWithoutDesks）を受ける
export function foundRowsOf(
  library: Library,
  query: string | undefined,
  naming: Naming,
  shown: LibraryShown,
): readonly FoundRow[] {
  const word = searchWord(query)
  if (word === NO_SEARCH) return NOTHING
  const found: FoundRow[] = []
  // from の中の行を探す（holder はその行を持つフォルダ。子の行を持つ映す行の下では、その行を持つフォルダ）
  const under = (from: string, holder: string, place: readonly string[]) => {
    const rows = rowsIn(library, from, naming, shown)
    if (rows.length === 0) return
    for (const row of rows) {
      if (row.title.toLocaleLowerCase().includes(word)) found.push({ ...row, holder, place })
      // 子の行を持つ映す行は、その名前を置き場所にして子の行を探す
      if (row.childRows) under(row.id, holder, [...place, row.title])
      else if (row.kind !== "page" && row.kind !== "shownRow")
        under(row.id, row.id, [...place, titleOf(library, "folder", row.id, naming) ?? NO_TITLE])
    }
  }
  under(HOME_ID, HOME_ID, [])
  return found.length === 0 ? NOTHING : found
}
