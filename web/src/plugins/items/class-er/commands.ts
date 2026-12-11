// クラスの箱とテーブルの箱の行のコマンド: 行の追加・編集のダイアログを開く、行を消す、行を動かす（箱のビューと、行の右クリックのメニューから呼ぶ）
import { hasOpenedPage } from "../../base"
import { ROW_ADD, ROW_MOVE, ROW_REMOVE, ROW_UPDATE, type Section } from "./actions"
import { ROW_ADD_DIALOG, ROW_EDIT_DIALOG } from "./boxes"
import { kit } from "./kit"

// 箱 box の区画 section の最後に行を足すダイアログを開く
export const BOX_ADD_ROW = kit.defineCommand({
  id: "box-add-row",
  performs: [ROW_ADD.id],
  permissionScope: "opened-page",
  title: "Add row",
  run: (ctx, a, { box, section }: { box: string; section: Section }) => {
    if (hasOpenedPage(ctx)) a.openDialog(ROW_ADD_DIALOG.id, { page: ctx.page.id, box, section })
  },
  when: hasOpenedPage,
})

// 行の中身を変えるダイアログを開く
export const BOX_EDIT_ROW = kit.defineCommand({
  id: "box-edit-row",
  performs: [ROW_UPDATE.id],
  permissionScope: "opened-page",
  title: "Edit row…",
  run: (ctx, a, { box, row }: { box: string; row: string }) => {
    if (hasOpenedPage(ctx)) a.openDialog(ROW_EDIT_DIALOG.id, { page: ctx.page.id, box, row })
  },
  when: hasOpenedPage,
})

// 行を消す
export const BOX_DELETE_ROW = kit.defineCommand({
  id: "box-delete-row",
  performs: [ROW_REMOVE.id],
  permissionScope: "opened-page",
  title: "Delete row",
  run: (ctx, a, { box, row }: { box: string; row: string }) => {
    if (hasOpenedPage(ctx)) a.perform(ROW_REMOVE.id, { box, rows: [row] }, { page: ctx.page.id })
  },
  when: hasOpenedPage,
})

// 行 row を、同じ区画の行 before の前（無ければ区画の最後）へ動かす（行のドラッグで落としたとき）
export const BOX_MOVE_ROW = kit.defineCommand({
  id: "box-move-row",
  performs: [ROW_MOVE.id],
  permissionScope: "opened-page",
  title: "Move row",
  run: (ctx, a, { box, row, before }: { box: string; row: string; before?: string }) => {
    if (hasOpenedPage(ctx))
      a.perform(ROW_MOVE.id, { box, row, ...(before === undefined ? {} : { before }) }, { page: ctx.page.id })
  },
  when: hasOpenedPage,
})
