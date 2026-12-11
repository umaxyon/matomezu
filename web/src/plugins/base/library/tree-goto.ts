// 書庫の画面のコマンドが、ツリーの行へ移る所: ツリーの行を押したときと同じ決めで、矢印キーと、開く・選ぶのコマンドが使う

import { NO_STATE } from "../../../core/def/plugin-state"
import type { CommandActions, ScreenCommandContext } from "../../../store/commands/def"
import { openedIn, shownIn, stopListing } from "./screen-reads"
import { LIBRARY_FOLDER, LIBRARY_PICKED, LIBRARY_UNFOLDED } from "./state"
import { arrivedAt, type TreeRow } from "./tree"

// ツリーの行 row へ移る（開くフォルダ・選ぶ行・中を出すフォルダは、ビューが行を押したときと同じに決める）。フォルダの中へ入るなら、検索をやめる（中身の一覧にその中身を出す）
export function goTo(
  ctx: ScreenCommandContext,
  a: CommandActions,
  row: Pick<TreeRow, "id" | "holder" | "holds"> | undefined,
): void {
  if (!row) return
  const now = ctx.pluginState(LIBRARY_UNFOLDED)
  const next = arrivedAt(ctx.folders, row, now, shownIn(ctx))
  if (next.folder !== openedIn(ctx)) a.updatePluginState(LIBRARY_FOLDER, () => next.folder)
  a.updatePluginState(LIBRARY_PICKED, () => (next.picked === undefined ? NO_STATE : next.picked))
  if (next.unfolded !== now) a.updatePluginState(LIBRARY_UNFOLDED, () => next.unfolded)
  if (row.holds) stopListing(ctx, a)
}
