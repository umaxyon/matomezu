// 書庫の画面のコマンドが、ツリーの行へ移る所: 矢印キーと、開く・選ぶのコマンドが使う。開くフォルダ・選ぶ行・中を出すフォルダは、行を押したとき（useLibraryArrival の arrive）と同じ arrivedAt で決める

import { NO_STATE } from "../../../core/def/plugin-state"
import type { CommandActions, ScreenCommandContext } from "../../../store/commands/def"
import { openedIn, shownIn, stopListing } from "./screen-reads"
import { LIBRARY_FOLDER, LIBRARY_PICKED, LIBRARY_UNFOLDED } from "./state"
import { arrivedAt, type TreeRow } from "./tree"

// ツリーの行 row へ移る。追う間でも、行そのものの中は出さない（行を押したときと違う: 矢印で下りるたびにフォルダの中が出ないように。中を出すのは別のコマンド）。
// stopsListing なら、検索と、出したままの一覧をやめる（中身の一覧にその中身を出す）。既定は、フォルダの中へ入るとき
export function goTo(
  ctx: ScreenCommandContext,
  a: CommandActions,
  row: Pick<TreeRow, "id" | "holder" | "holds"> | undefined,
  stopsListing: boolean = row?.holds === true,
): void {
  if (!row) return
  const now = ctx.pluginState(LIBRARY_UNFOLDED)
  const next = arrivedAt(ctx.folders, row, now, shownIn(ctx), false)
  if (next.folder !== openedIn(ctx)) a.updatePluginState(LIBRARY_FOLDER, () => next.folder)
  a.updatePluginState(LIBRARY_PICKED, () => (next.picked === undefined ? NO_STATE : next.picked))
  if (next.unfolded !== now) a.updatePluginState(LIBRARY_UNFOLDED, () => next.unfolded)
  if (stopsListing) stopListing(ctx, a)
}
