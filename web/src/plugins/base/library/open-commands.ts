// 書庫の画面のコマンド（開く・選ぶ・参照を置く）: 選んでいる物（右クリックのメニューからは右クリックした物、ツリーのキーからはツリーで今いる行）を開く・分割で開く、
// 参照元へ移る、参照エントリを置くブックを書庫で選ぶ・選んだ物を使う
// キーとキーの範囲は library/keys.ts

import { placeOf } from "../../../core/entries"
import { inSight, referableTarget } from "../../../core/references"
import type { OpenTo } from "../../../store/actions"
import type { CommandActions, ScreenCommandContext } from "../../../store/commands/def"
import { kit } from "../kit"
import type { Choosing, Chosen } from "./choosing"
import { openFromLibrary, openSplitFromLibrary, placeChosen } from "./open-from"
import { NOT_OPENED, openTargetOf } from "./open-target"
import { LIBRARY_REFERENCE_ADD } from "./reference-actions"
import { referenceEntryOf } from "./reference-entries"
import { choosingIn, endAttached, runChosen, runShownRowCommand } from "./screen"
import {
  awayRowAt,
  chosenIn,
  entryOf,
  findsNamed,
  lookIn,
  type Named,
  openedRow,
  opening,
  plainShownRowAt,
  shownIn,
  splitOpening,
} from "./screen-reads"
import { libraryShownReadsOf } from "./shown-rows"
import { LIBRARY_CHOOSING, LIBRARY_PICKED } from "./state"
import { goTo } from "./tree-goto"
import { realOf } from "./workdesk-rows"

// 選んだ物 chosen を使う: 参照エントリを置くか（placeChosen）、ページを選んで始めたコマンドに渡す（runChosen）か、郵便に添える（endAttached）
function applyChosen(ctx: ScreenCommandContext, a: CommandActions, choosing: Choosing, chosen: Chosen): void {
  if ("page" in chosen) runChosen(ctx, a, chosen.choosing, chosen.page)
  else if ("attached" in chosen) endAttached(ctx, a, chosen.choosing, chosen.attached)
  else placeChosen(ctx, a, choosing, chosen)
}

// 書庫で選んでいる間の開く: 選べる行は、選んで使う（applyChosen）。中へ入れる行（chooseLookOf）は中身の一覧で中へ入る（窓には開かない）。ほかの行は何もしない
function openWhileChoosing(ctx: ScreenCommandContext, a: CommandActions, choosing: Choosing, named?: Named): void {
  const look = lookIn(ctx, choosing, named)
  if (look?.chosen) {
    applyChosen(ctx, a, choosing, look.chosen)
    return
  }
  if (!look?.enters) return
  const found = openedRow(ctx, named)
  const target = found === undefined ? NOT_OPENED : openTargetOf(ctx.folders, found.row, found.shown)
  if (target === NOT_OPENED) return
  if (target.to === "folder") goTo(ctx, a, { id: target.folder, holder: target.folder, holds: true })
  else if (target.to === "book") goTo(ctx, a, { id: target.book, holder: target.book, holds: true })
}

// 書庫で選んでいる間に、選べる行を選んで使う（applyChosen。参照エントリを置くために選んでいる間は、その行の吹き出しの［参照を置く］・［ここに置く］）。選べない行・選んでいない間は何もしない
export const LIBRARY_CHOOSE_PLACE = kit.defineScreenCommand({
  id: "library-choose-place",
  readsSubjects: libraryShownReadsOf,
  title: "Add reference",
  performs: [LIBRARY_REFERENCE_ADD.id],
  run: (ctx, a, named: Named | undefined) => {
    const choosing = choosingIn(ctx)
    const chosen = choosing && chosenIn(ctx, choosing, named)
    if (choosing && chosen) applyChosen(ctx, a, choosing, chosen)
  },
  performsWith: (ctx, named) => {
    const choosing = choosingIn(ctx)
    const chosen = choosing && chosenIn(ctx, choosing, named)
    return chosen && "of" in chosen ? [{ action: LIBRARY_REFERENCE_ADD.id, args: chosen }] : []
  },
  when: ctx => choosingIn(ctx) !== undefined,
})

// 参照を置く…（書庫の右クリックのメニュー）が指す物: 受け取った行の実の物が、書庫の見える所の、バインダの外のページかバインダのとき（参照エントリを置くために選んでいる間は出さない）
function placeable(ctx: ScreenCommandContext, named?: Named): Choosing | undefined {
  if (choosingIn(ctx)) return undefined
  const entry = named && "folder" in named ? undefined : entryOf(ctx, named)
  if (entry === undefined) return undefined
  const real = realOf(shownIn(ctx).desks, ctx.folders, entry)
  const kind = placeOf(ctx.folders, real)?.ref.kind
  if (kind !== "page" && kind !== "binder") return undefined
  return referableTarget(ctx.folders, { kind, id: real }) ? { choose: "book", of: { kind, id: real } } : undefined
}

// 参照を置く…: 受け取ったページかバインダを指す参照エントリを置くブックを、書庫で選び始める（選んでいる行は外す。書庫は開いたまま）
export const LIBRARY_REFERENCE_PLACE = kit.defineScreenCommand({
  id: "library-reference-place",
  readsSubjects: libraryShownReadsOf,
  title: "Place reference…",
  run: (ctx, a, named: Named | undefined) => {
    const choosing = placeable(ctx, named)
    if (choosing === undefined) return
    a.updatePluginState(LIBRARY_CHOOSING, () => choosing)
    a.resetPluginState(LIBRARY_PICKED)
  },
  when: ctx => choosingIn(ctx) === undefined,
  accepts: findsNamed(placeable),
})

// 開く: フォルダは中身の一覧で中へ入り、ブック・ページ・バインダ・ブックの外のページは窓に出す（書庫の画面の行を 2 回押す・Enter・右クリックのメニューの「開く」の、ただ 1 つの道）。
// 名指した物が開けるときだけ出す（フォルダも）。参照エントリを置くために選んでいる間は、窓に出さず（openWhileChoosing）、右クリックのメニューにも出さない
export const LIBRARY_ENTRY_OPEN = kit.defineScreenCommand({
  id: "library-entry-open",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Open",
  run: (ctx, a, named: Named | undefined) => {
    const choosing = choosingIn(ctx)
    if (choosing) return openWhileChoosing(ctx, a, choosing, named)
    const row = plainShownRowAt(ctx, named)
    // 開くコマンドを名乗らない行は、検索をやめて選ぶ（中身の代わりに出すビューが、選んだ行を読む）
    if (row) {
      if (row.def.open !== undefined) return runShownRowCommand(ctx, a, row.def.open, row.id)
      goTo(ctx, a, { id: row.id, holder: row.folder, holds: false }, true)
      return
    }
    const away = awayRowAt(ctx, named)
    if (away) return goTo(ctx, a, away)
    const target = opening(ctx, named)
    if (!target) return
    if (target.to === "folder") return goTo(ctx, a, { id: target.folder, holder: target.folder, holds: true })
    openFromLibrary(ctx, a, target)
  },
  when: ctx => choosingIn(ctx) === undefined || !ctx.contextMenuOpen,
  accepts: (ctx, named) =>
    choosingIn(ctx) !== undefined ||
    plainShownRowAt(ctx, named) !== undefined ||
    awayRowAt(ctx, named) !== undefined ||
    opening(ctx, named) !== undefined,
})

// 分割で開く: ブックとその中のページ・ワーカーブックを、呼ばれたスクリーンを起点に上下に分けて窓に出す（右クリックのメニューの「分割で開く」と Mod+Enter。窓が低ければ窓いっぱいに）
export const LIBRARY_ENTRY_OPEN_SPLIT = kit.defineScreenCommand({
  id: "library-entry-open-split",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Open split",
  run: (ctx, a, named: Named | undefined) => {
    const opens = splitOpening(ctx, named)
    if (opens === undefined) return
    openSplitFromLibrary(ctx, a, opens)
  },
  when: () => true,
  accepts: findsNamed(splitOpening),
})

// 参照元へ移動: 参照エントリ reference の指す先を、書庫から開くのと同じく窓に出す（指す先がゴミ箱・読めない物のフォルダに居れば出さない）
export const LIBRARY_REFERENCE_SOURCE = kit.defineScreenCommand({
  id: "library-reference-source",
  readsSubjects: libraryShownReadsOf,
  title: "Go to source",
  run: (ctx, a, { reference }: { reference: string }) => {
    const target = sourceOf(ctx, reference)
    if (target) openFromLibrary(ctx, a, target)
  },
  when: () => true,
  accepts: (ctx, { reference }) => sourceOf(ctx, reference) !== undefined,
})

// 参照エントリ reference の指す先を開く所（見えなければ・参照エントリを置くために選んでいる間は undefined）
function sourceOf(ctx: ScreenCommandContext, reference: string): OpenTo | undefined {
  if (choosingIn(ctx)) return undefined
  const ref = referenceEntryOf(ctx.folders, reference)
  if (ref?.kind !== "reference" || !inSight(ctx.folders, ref.of.id)) return undefined
  const target = openTargetOf(ctx.folders, { id: ref.of.id, kind: ref.of.kind, readable: true }, shownIn(ctx))
  return target === NOT_OPENED || target.to === "folder" ? undefined : target
}
