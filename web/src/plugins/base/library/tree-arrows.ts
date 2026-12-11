// 書庫の画面のコマンド（矢印キー）: ツリーで上・下の行へ移る・中を出す・しまう・持つフォルダの行へ移る、中身の一覧で前・次の行か上・下の段の行を選ぶ。
// 行へ移る goTo は、ツリーの行を押したときと同じ決めで、開く・選ぶのコマンドも使う
// キーとキーの範囲は library/keys.ts

import { NO_STATE } from "../../../core/def/plugin-state"
import { type CommandActions, type ScreenCommandContext, unreadableItemsIn } from "../../../store/commands/def"
import { kit } from "../kit"
import { contentIdsOf } from "./library-rows"
import { contentsIn, openedIn, pickedIn, shownIn, stopListing } from "./screen-reads"
import { unreadableShownIn } from "./show-unreadable"
import { libraryShownReadsOf } from "./shown-rows"
import { LIBRARY_COLUMNS, LIBRARY_FOLDER, LIBRARY_PICKED, LIBRARY_UNFOLDED } from "./state"
import { arrivedAt, type TreeRow, treeCurrentOf, treeRowsOf } from "./tree"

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

// 呼ばれた場所の書庫の画面のツリー: 出ている行 rows と、今いる行の位置 i（出ていなければ -1）と、中を出しているフォルダ unfolded
function treeAt(ctx: ScreenCommandContext) {
  const unfolded = ctx.pluginState(LIBRARY_UNFOLDED)
  const shown = shownIn(ctx)
  const rows = treeRowsOf(ctx.folders, unfolded, unreadableShownIn(ctx.catalog, ctx.settings), shown)
  const at = treeCurrentOf(ctx.folders, openedIn(ctx), pickedIn(ctx), shown)
  return { rows, unfolded, i: rows.findIndex(r => r.id === at) }
}

// ツリーで、上・下の行へ移る
export const LIBRARY_TREE_MOVE = kit.defineScreenCommand({
  id: "library-tree-move",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Move in the tree",
  run: (ctx, a, { to }: { to: "up" | "down" }) => {
    const { rows, i } = treeAt(ctx)
    goTo(ctx, a, rows[to === "down" ? i + 1 : i - 1])
  },
  when: () => true,
})

// ツリーで、中を出している行なら中をしまい、ほかは、それを持つフォルダの行へ移る
export const LIBRARY_TREE_FOLD_OR_PARENT = kit.defineScreenCommand({
  id: "library-tree-fold-or-parent",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Fold or go to the parent",
  run: (ctx, a) => {
    const { rows, unfolded, i } = treeAt(ctx)
    const row = rows[i]
    if (!row) return
    if (row.unfolded === true) a.updatePluginState(LIBRARY_UNFOLDED, () => unfolded.filter(id => id !== row.id))
    else if (row.holder !== row.id)
      goTo(
        ctx,
        a,
        rows.find(r => r.id === row.holder),
      )
  },
  when: () => true,
})

// ツリーで、中をしまっている行なら中を出し、中を出している行なら、その下の行へ移る
export const LIBRARY_TREE_UNFOLD_OR_NEXT = kit.defineScreenCommand({
  id: "library-tree-unfold-or-next",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Unfold or go inside",
  run: (ctx, a) => {
    const { rows, unfolded, i } = treeAt(ctx)
    const row = rows[i]
    if (!row) return
    if (row.unfolded === false) a.updatePluginState(LIBRARY_UNFOLDED, () => [...unfolded, row.id])
    else if (row.unfolded === true && rows[i + 1]?.holder === row.id) goTo(ctx, a, rows[i + 1])
  },
  when: () => true,
})

// 中身の一覧で、選んでいる行の前・次の行か、上・下の段の行を選ぶ（選んでいなければ、最初の行）。行の順はビューと同じ contentIdsOf、段の列の数は、ビューが測った LIBRARY_COLUMNS
export const LIBRARY_PICK_MOVE = kit.defineScreenCommand({
  id: "library-pick-move",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Pick the neighbour",
  run: (ctx, a, { to }: { to: PickTo }) => {
    const ids = contentIdsOf(ctx.folders, unreadableItemsIn(ctx), contentsIn(ctx), shownIn(ctx))
    const picked = pickedIn(ctx)
    const i = picked === undefined ? -1 : ids.indexOf(picked)
    const next = i < 0 ? ids[0] : ids[pickedAfter(to, i, ids.length, ctx.pluginState(LIBRARY_COLUMNS))]
    if (next !== undefined) a.updatePluginState(LIBRARY_PICKED, () => next)
  },
  when: () => true,
})

type PickTo = "previous" | "next" | "up" | "down"

// 行 count 個を columns 列で並べたとき、i 番目の行から to へ動いた先の番号（範囲の外なら、無い番号のまま返す）。
// 下の段が短くて真下に行が無いときは、下の段の最後の行
function pickedAfter(to: PickTo, i: number, count: number, columns: number): number {
  if (to === "previous") return i - 1
  if (to === "next") return i + 1
  if (to === "up") return i - columns
  const below = i + columns
  const lastRow = Math.floor((count - 1) / columns)
  return below < count || Math.floor(i / columns) === lastRow ? below : count - 1
}
