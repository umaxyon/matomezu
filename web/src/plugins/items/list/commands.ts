// リストの行のコマンド: 行の追加（最後に・行の下に）・編集のダイアログを開く、行を消す（選んでいる行を Delete で消すのも）、チェックを入れ切りする、行を動かす、行の下の端をドラッグして高さを変える（リストのビューと、行の右クリックのメニューから呼ぶ）
import { type CommandContext, type ItemPage, type Point, slideOf, walkShapes } from "../../../plugin-api"
import { hasOpenedPage, toPaperDelta } from "../../base"
import { ROW_ADD, ROW_CHECK, ROW_LINES, ROW_MOVE, ROW_REMOVE, ROW_UPDATE } from "./actions"
import { kit } from "./kit"
import { LIST, LIST_ROWS_SCOPE, type ListRow, ROW_ADD_DIALOG, ROW_EDIT_DIALOG } from "./list"
import { linesFor } from "./size"

// リスト list の最後に行を足すダイアログを開く
export const LIST_ADD_ROW = kit.defineCommand({
  id: "list-add-row",
  performs: [ROW_ADD.id],
  permissionScope: "opened-page",
  title: "Add row",
  run: (ctx, a, { list }: { list: string }) => {
    if (hasOpenedPage(ctx)) a.openDialog(ROW_ADD_DIALOG.id, { page: ctx.page.id, list })
  },
  when: hasOpenedPage,
})

// 行 row のすぐ下（データの並びで次）に行を足すダイアログを開く（行の右クリックのメニュー）
export const LIST_ADD_ROW_BELOW = kit.defineCommand({
  id: "list-add-row-below",
  performs: [ROW_ADD.id],
  permissionScope: "opened-page",
  title: "Add row below",
  run: (ctx, a, { list, row }: { list: string; row: string }) => {
    if (!hasOpenedPage(ctx)) return
    const rows = walkLists(ctx.page).find(l => l.id === list)?.rows ?? []
    const before = rows[rows.indexOf(row) + 1]
    a.openDialog(ROW_ADD_DIALOG.id, { page: ctx.page.id, list, ...(before === undefined ? {} : { before }) })
  },
  when: hasOpenedPage,
})

// 行の中身を変えるダイアログを開く
export const LIST_EDIT_ROW = kit.defineCommand({
  id: "list-edit-row",
  performs: [ROW_UPDATE.id],
  permissionScope: "opened-page",
  title: "Edit row…",
  run: (ctx, a, { list, row }: { list: string; row: string }) => {
    if (hasOpenedPage(ctx)) a.openDialog(ROW_EDIT_DIALOG.id, { page: ctx.page.id, list, row })
  },
  when: hasOpenedPage,
})

// 行を消す
export const LIST_DELETE_ROW = kit.defineCommand({
  id: "list-delete-row",
  performs: [ROW_REMOVE.id],
  permissionScope: "opened-page",
  title: "Delete row",
  run: (ctx, a, { list, row }: { list: string; row: string }) => {
    if (hasOpenedPage(ctx)) a.perform(ROW_REMOVE.id, { list, rows: [row] }, { page: ctx.page.id })
  },
  when: hasOpenedPage,
})

// 選んでいる物が、開いているページの 1 つのリストの行だけなら、そのリストと行（でなければ null）
function selectedRows(ctx: CommandContext): { page: string; list: string; rows: readonly string[] } | null {
  const { selection } = ctx.stage
  if (!hasOpenedPage(ctx) || selection.length === 0) return null
  const page = ctx.page
  const list = walkLists(page).find(l => selection.every(id => l.rows.includes(id)))
  return list ? { page: page.id, list: list.id, rows: selection } : null
}

// ページのリスト（紙の上はどの深さも、スライドの並びも）と、その行の id
const walkLists = (page: ItemPage) =>
  [...walkShapes(page).map(({ shape }) => shape), ...slideOf(page)].flatMap(shape =>
    shape.item === LIST.id ? [{ id: shape.id, rows: ((shape.children ?? []) as ListRow[]).map(r => r.id) }] : [],
  )

// 選んでいる行を消し、選択を外す（選んでいる物が 1 つのリストの行だけのとき。行の並びのキーの範囲の Delete）
export const LIST_DELETE_ROWS = kit.defineCommand({
  id: "list-delete-rows",
  performs: [ROW_REMOVE.id],
  permissionScope: "opened-page",
  title: "Delete rows",
  run: (ctx, a) => {
    const found = selectedRows(ctx)
    if (!found) return
    const done = a.perform(ROW_REMOVE.id, { list: found.list, rows: [...found.rows] }, { page: found.page })
    if (done.ok) a.select([])
  },
  when: ctx => selectedRows(ctx) !== null,
})

// 行のチェックを入れる・外す
export const LIST_CHECK = kit.defineCommand({
  id: "list-check",
  performs: [ROW_CHECK.id],
  permissionScope: "opened-page",
  title: "Check",
  run: (ctx, a, { list, row, checked }: { list: string; row: string; checked: boolean }) => {
    if (hasOpenedPage(ctx)) a.perform(ROW_CHECK.id, { list, row, checked }, { page: ctx.page.id })
  },
  when: hasOpenedPage,
})

// 行の下の端を、画面の上で by だけ動かしたとき: 高さ height（紙の上）の行を、一番近い行数の高さにする（size.ts の linesFor）
export const LIST_STRETCH_ROW = kit.defineCommand({
  id: "list-stretch-row",
  performs: [ROW_LINES.id],
  permissionScope: "opened-page",
  title: "Set row heights",
  run: (ctx, a, { list, row, height, by }: { list: string; row: string; height: number; by: Point }) => {
    if (!hasOpenedPage(ctx)) return
    const lines = linesFor(height + toPaperDelta(ctx.stage, by).y)
    a.perform(ROW_LINES.id, { list, rows: [row], lines }, { page: ctx.page.id })
  },
  when: hasOpenedPage,
})

// 行を動かす: リスト to（無ければ同じリスト）の行 before の前（無ければ最後）へ（行のドラッグで離したとき）
export const LIST_MOVE_ROW = kit.defineCommand({
  id: "list-move-row",
  performs: [ROW_MOVE.id],
  permissionScope: "opened-page",
  title: "Move row",
  run: (ctx, a, args: { list: string; row: string; to: string; before?: string }) => {
    if (!hasOpenedPage(ctx)) return
    const before = args.before === undefined ? {} : { before: args.before }
    a.perform(ROW_MOVE.id, { list: args.list, row: args.row, to: args.to, ...before }, { page: ctx.page.id })
  },
  when: hasOpenedPage,
})

// 選んでいる行を消すキー（Mac の delete キーは Backspace として届く）
export const LIST_KEYS = [
  kit.defineKey({ id: "list-delete-rows-delete", key: "Delete", command: LIST_DELETE_ROWS.id, scope: LIST_ROWS_SCOPE }),
  kit.defineKey({
    id: "list-delete-rows-backspace",
    key: "Backspace",
    command: LIST_DELETE_ROWS.id,
    scope: LIST_ROWS_SCOPE,
  }),
]
