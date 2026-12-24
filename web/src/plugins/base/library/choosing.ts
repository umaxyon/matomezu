// 書庫で選んでいる間: 参照エントリを置くために選ぶか、コマンドに渡すページを選ぶ（choosesPage を名乗ったコマンド）。選んでいる物が続けられるか・行の扱い・行を選んだときの物

import { placeOf } from "../../../core/entries"
import { type Problem, problem } from "../../../core/errors"
import type { Folders } from "../../../core/folders"
import { holdsNewReference, referableIn, referableTarget } from "../../../core/references"
import type { ReferenceEntry } from "../../../core/schema/book"
import { type Warning, warning } from "../../../core/warnings"
import type { StageListed } from "../../../core/window"
import type { PluginsCheckDef } from "../../../store/plugin"
import { copyable } from "./entries"
import type { LibraryShown } from "./shown-rows"
import { realOf } from "./workdesk-rows"

// 書庫で選んだページを受けるコマンドの印（定義オブジェクトの拡張ポイントに書き足す。ステージから呼ぶコマンドだけが書く）: 選べるページのタイプ pageType と、
// 初めに中身の一覧に出すシステムフォルダ systemFolder（選べるのはタイプで決まり、ほかのフォルダへも移れる）。library-page-choose がこれを読んで選ばせ、
// 選んだページの id を引数の chosen に足してそのコマンドを呼ぶ（chosen の形はそのコマンドの accepts が確かめる）
declare module "../../../core/catalog" {
  interface CommandExtras {
    choosesPage?: { pageType: string; systemFolder: string }
  }
}

// choosesPage を書けるのはステージで呼ぶコマンドだけ（でなければ E339）。名指したタイプかシステムフォルダが機能台帳に無ければ warning（W040。
// library-page-choose はそのコマンドを受けない）
export const CHOOSES_PAGE_CHECK: PluginsCheckDef = (catalog, plugins) =>
  plugins.flatMap(p =>
    (p.commands ?? []).flatMap(c => {
      const chooses = c.choosesPage
      if (chooses === undefined) return []
      if (c.from === "screen") return [problem("E339", { id: c.id }) as Problem | Warning]
      const missing = [
        ...(catalog.pageTypes.has(chooses.pageType) ? [] : [{ kind: "pageType", name: chooses.pageType }]),
        ...(catalog.systemFolders.has(chooses.systemFolder)
          ? []
          : [{ kind: "systemFolder", name: chooses.systemFolder }]),
      ]
      return missing.map(m => warning("W040", p.id, { id: c.id, ...m }))
    }),
  )

// 書庫で参照エントリを置くために選んでいる間の物: ブック book に置く参照エントリの指す先を選ぶ（referred。ページタブの＋の「参照…」から）か、of を指す参照エントリを置くブックを選ぶ（book。書庫の右クリックの「参照を置く…」から）
// または、コマンドに渡すページを選ぶ（page。ステージ stage から呼んだコマンド command に、引数 args と選んだページの id chosen を渡す。選べるのはタイプ pageType のページ。
// opened は選び始めたときにそのステージで開いていたページの id か NO_PAGE）
export type Choosing =
  | { choose: "referred"; book: string }
  | { choose: "book"; of: ReferenceEntry["of"] }
  | ChoosingPage
  | ChoosingAttached
// 添える物（写せるページ・バインダ・ブック。copyable）を選ぶ。選ぶか取消すと、選び始めたスクリーン from でコマンド command を引数 args に chosen（選んだ物。取消したなら無い）を足して呼ぶ
export interface ChoosingAttached {
  choose: "attached"
  from: string
  command: string
  args: Readonly<Record<string, unknown>>
}
export interface ChoosingPage {
  choose: "page"
  pageType: string
  stage: string
  opened: string
  command: string
  args: Readonly<Record<string, unknown>>
}

// 選んだ物: 置く参照エントリの置き先と指す先か、コマンドに渡すページ page と、それを選んでいた物 choosing
export type Chosen =
  | { book: string; of: ReferenceEntry["of"] }
  | { page: string; choosing: ChoosingPage }
  | { attached: string; choosing: ChoosingAttached }

// ページ id のタイプを引く口（読めないページは undefined）
export type TypeOf = (page: string) => string | undefined

// 選んでいる物 choosing が今も続けられるか: 置く先のブック・指す先が書庫の見える所に在るか、コマンドに渡すページを選んでいるなら、始めたステージが並びに在り（stages は
// 窓のステージの並び）、選び始めたときと同じページを開いている。続けられなければ undefined（選んでいない間と同じに扱う）
export function choosingNow(
  folders: Folders,
  stages: readonly StageListed[],
  choosing: Choosing | undefined,
): Choosing | undefined {
  if (choosing === undefined || choosing.choose === "attached") return choosing
  if (choosing.choose === "page")
    return stages.some(st => st.id === choosing.stage && st.page === choosing.opened) ? choosing : undefined
  if (choosing.choose === "referred") return holdsNewReference(folders, choosing.book) ? choosing : undefined
  return referableTarget(folders, choosing.of) ? choosing : undefined
}

// 窓のスクリーン screens の、どれかに並ぶステージ
export const stagesIn = (screens: readonly { stageList: readonly StageListed[] }[]): readonly StageListed[] =>
  screens.flatMap(s => s.stageList)

// 選んでいる物 choosing での行 id の扱い: 選べるなら chosen に選んだ物。選べないとき、中へ入れる行なら enters（フォルダと、置く参照エントリを置くために選んでいるときのブック）。
// どちらでもない行は薄く描き、押しても何もしない
export function chooseLookOf(
  folders: Folders,
  choosing: Choosing,
  id: string,
  shown: LibraryShown,
  typeOf: TypeOf,
  duplicates: (type: string) => boolean, // そのタイプのページを写せるか
): { chosen: Chosen | undefined; enters: boolean } {
  const chosen = chosenBy(folders, choosing, id, shown, typeOf, duplicates)
  const kind = placeOf(folders, realOf(shown.desks, folders, id))?.ref.kind
  return {
    chosen,
    enters: chosen === undefined && (kind === "folder" || (choosing.choose === "referred" && kind === "book")),
  }
}

// 選んでいる物 choosing で、行 id を選べるか（作業机の下の行は実の物で）。選べるなら、置く参照エントリの置き先と指す先か、コマンドに渡すページ
export function chosenBy(
  folders: Folders,
  choosing: Choosing,
  id: string,
  shown: LibraryShown,
  typeOf: TypeOf,
  duplicates: (type: string) => boolean, // そのタイプのページを写せるか
): Chosen | undefined {
  const real = realOf(shown.desks, folders, id)
  const kind = placeOf(folders, real)?.ref.kind
  if (choosing.choose === "page")
    return kind === "page" && typeOf(real) === choosing.pageType ? { page: real, choosing } : undefined
  if (choosing.choose === "attached")
    return copyable(folders, real, typeOf, duplicates) ? { attached: real, choosing } : undefined
  if (choosing.choose === "referred") {
    if (kind !== "page" && kind !== "binder") return undefined
    const of = { kind, id: real }
    return referableIn(folders, choosing.book, of) ? { book: choosing.book, of } : undefined
  }
  return kind === "book" && referableIn(folders, real, choosing.of) ? { book: real, of: choosing.of } : undefined
}
