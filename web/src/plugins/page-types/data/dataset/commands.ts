// データセットのページの格子のコマンドとキー: 選んだセルの入力Form が名乗るキーの範囲 DATASET_SHEET_KEY_SCOPE のキーで、格子（sheet.ts）を動かす・入る・決める・戻す。
// 格子の変わりに書く差分があれば page-update で書き、書けたときだけ格子を変える（断られたらトースト）
import type { ActionId, CommandContext } from "../../../../plugin-api"
import { NO_CLIP_EVENT, NO_PAGE, NO_STATE } from "../../../../plugin-api"
import { refusalToast } from "../../../base"
import { kit } from "../kit"
import { DATASET, tableOf } from "./dataset"
import { type ColumnPlan, type ColumnRefusal, columnsApplied, type Draft, draftArgs, parseTsv, toDraft } from "./draft"
import {
  addRowAt,
  cancel,
  clear,
  DATASET_SHEET,
  enterCell,
  moveDown,
  moveNext,
  NO_ADDED,
  paste,
  positionOf,
  ROW_GONE,
  type RowRef,
  removeRowAt,
  type SheetState,
  STUCK,
  type Step,
  select,
  settle,
  startSheet,
  typed,
} from "./sheet"
import { type DatasetTable, MAX_ROWS } from "./table"

const PAGE_UPDATE = "@matomezu/base:page-update" satisfies ActionId

// 選んだセルの入力Form が名乗る範囲
export const DATASET_SHEET_KEY_SCOPE = kit.defineKeyScope({
  id: "sheet",
  title: "Dataset cells",
  commandsFrom: "stage",
})

// 開いているデータセットのページの格子と表（無ければ null）
function sheetOf(ctx: CommandContext): { s: SheetState; table: DatasetTable; page: string } | null {
  if (ctx.page === NO_PAGE || ctx.page.type !== DATASET.id) return null
  const s = ctx.pluginState(DATASET_SHEET)
  if (s === NO_STATE || s.page !== ctx.page.id) return null
  return { s, table: tableOf(ctx.page), page: ctx.page.id }
}

type Actions = Parameters<typeof DATASET_SHEET_TYPE.run>[1]

// 格子の変わり step を当てる: 書く差分があれば書き、書けたときだけ格子を変える（断られたらトースト）
function apply(ctx: CommandContext, a: Actions, page: string, step: Step | typeof STUCK): void {
  if (step !== STUCK) write(ctx, a, page, step.edits, step.sheet)
}

// ページ page のフィールド fields を書き、書けたときだけ格子を next にする（書く物が無ければ格子だけ）
function write(ctx: CommandContext, a: Actions, page: string, fields: object | undefined, next: SheetState): void {
  if (fields) {
    const done = a.perform(PAGE_UPDATE, { fields: fields as Record<string, unknown> }, { page })
    if (!done.ok) {
      a.showToast(refusalToast(ctx.catalog, done, kit.message("Could not write the cells")))
      return
    }
  }
  a.updatePluginState(DATASET_SHEET, () => next)
}

type Title = Parameters<typeof kit.defineScreenCommand>[0]["title"]

// 格子を run で変えるコマンド（when が合うときだけ出す）。書くのが認可ステップに止められても押せ、止められたら書かずにトーストで知らせる
function sheetCommand<const Id extends string>(
  id: Id,
  title: Title,
  when: (s: SheetState) => boolean,
  run: (s: SheetState, table: DatasetTable) => Step | typeof STUCK,
) {
  return kit.defineCommand({
    id,
    title,
    performs: [PAGE_UPDATE],
    permissionScope: "opened-page",
    denied: "runs",
    run: (ctx, a) => {
      const at = sheetOf(ctx)
      if (at && when(at.s)) apply(ctx, a, at.page, run(at.s, at.table))
    },
    when: ctx => {
      const at = sheetOf(ctx)
      return at !== null && when(at.s)
    },
  })
}

const notEditing = (s: SheetState) => s.entered !== "edit"
const always = () => true
const outside = (s: SheetState) => s.entered === "none"
const step = (s: SheetState): Step => ({ sheet: s })

export const DATASET_SHEET_UP = sheetCommand("sheet-up", "Cell above", notEditing, (s, t) =>
  select(s, t, s.cell.row - 1, s.cell.col),
)
export const DATASET_SHEET_DOWN = sheetCommand("sheet-down", "Cell below", notEditing, (s, t) =>
  select(s, t, s.cell.row + 1, s.cell.col),
)
export const DATASET_SHEET_LEFT = sheetCommand("sheet-left", "Cell to the left", notEditing, (s, t) =>
  select(s, t, s.cell.row, s.cell.col - 1),
)
export const DATASET_SHEET_RIGHT = sheetCommand("sheet-right", "Cell to the right", notEditing, (s, t) =>
  select(s, t, s.cell.row, s.cell.col + 1),
)
export const DATASET_SHEET_NEXT = sheetCommand("sheet-next", "Next cell", always, (s, t) => moveNext(s, t, false))
export const DATASET_SHEET_PREVIOUS = sheetCommand("sheet-previous", "Previous cell", always, (s, t) =>
  moveNext(s, t, true),
)
export const DATASET_SHEET_COMMIT_DOWN = sheetCommand("sheet-commit-down", "Confirm and go down", always, (s, t) =>
  moveDown(s, t, false),
)
export const DATASET_SHEET_COMMIT_UP = sheetCommand("sheet-commit-up", "Confirm and go up", always, (s, t) =>
  moveDown(s, t, true),
)
// 焦点が外れたら、書いているセルを決める（決められなければ、印のまま入っている）
export const DATASET_SHEET_SETTLE = sheetCommand("sheet-settle", "Confirm cell", always, settle)
export const DATASET_SHEET_EDIT = sheetCommand("sheet-edit", "Edit cell", outside, (s, t) => step(enterCell(s, t)))
export const DATASET_SHEET_CLEAR = sheetCommand("sheet-clear", "Clear cell", outside, clear)
export const DATASET_SHEET_CANCEL = sheetCommand(
  "sheet-cancel",
  "Cancel cell",
  s => s.entered !== "none" || (s.added !== NO_ADDED && s.added.at === s.cell.row),
  (s, t) => step(cancel(s, t)),
)

// 選んだセルの字を書く（ビューの入力Form が、打つたびに呼ぶ。書くのはセルを決めたとき）
export const DATASET_SHEET_TYPE = kit.defineCommand({
  id: "sheet-type",
  title: "Type in cell",
  run: (ctx, a, { text }: { text: string }) => {
    const at = sheetOf(ctx)
    if (at) a.updatePluginState(DATASET_SHEET, () => typed(at.s, text))
  },
  when: ctx => sheetOf(ctx) !== null,
})

// セルを押して選ぶ（ビュー。選んでいたセルを決めてから。決められなければ動かない）
export const DATASET_SHEET_SELECT = kit.defineCommand({
  id: "sheet-select",
  title: "Select cell",
  performs: [PAGE_UPDATE],
  permissionScope: "opened-page",
  denied: "runs",
  run: (ctx, a, { row, col }: { row: number; col: number }) => {
    const at = sheetOf(ctx)
    if (at) apply(ctx, a, at.page, select(at.s, at.table, row, col))
  },
  when: ctx => sheetOf(ctx) !== null,
})

// OS のクリップボードのタブ区切りの字（表計算からコピーした表など）を、選んだセルから貼る（キー。セルに入っている間は、入力Form が字に差し込む）。
// 読めない字があれば貼らずにトーストで知らせる。クリップボードのイベントの外では、データセットの物が matomezuクリップ置き場に入らないので何もしない
export const DATASET_SHEET_PASTE = kit.defineCommand({
  id: "sheet-paste",
  title: "Paste cells",
  performs: [PAGE_UPDATE],
  permissionScope: "opened-page",
  denied: "runs",
  clipboard: "paste",
  run: (ctx, a) => {
    const at = sheetOf(ctx)
    const text = a.clipboard.readText()
    if (!at || !outside(at.s) || text === NO_CLIP_EVENT) return
    const done = paste(at.s, at.table, parseTsv(text))
    if (done === "not-numbers" || done === "added-unfilled") {
      const message =
        done === "not-numbers"
          ? kit.message("Some pasted cells are not numbers")
          : kit.message("Fill the added row first")
      a.showToast({ kind: "warn", message })
      return
    }
    apply(ctx, a, at.page, done)
  },
  when: ctx => {
    const at = sheetOf(ctx)
    return at !== null && outside(at.s)
  },
})

// 表 table に列の設定の並び plan を当てはめた表の下書き（当てはめられない列があれば、その列と理由）
export const columnsReplaced = (table: DatasetTable, plan: readonly ColumnPlan[]): Draft | ColumnRefusal =>
  columnsApplied(toDraft(table), plan)

// 表を丸ごと draft に入れ替える（列の設定とインポート）。書けたら、格子は左上から
export const DATASET_SHEET_REPLACE = kit.defineCommand({
  id: "sheet-replace",
  title: "Replace table",
  performs: [PAGE_UPDATE],
  permissionScope: "opened-page",
  run: (ctx, a, { draft }: { draft: Draft }) => {
    const at = sheetOf(ctx)
    if (!at) return
    const args = draftArgs(draft)
    if (!args) {
      a.showToast({ kind: "warn", message: kit.message("Could not write the cells") })
      return
    }
    write(ctx, a, at.page, args, startSheet(at.page))
  },
  when: ctx => sheetOf(ctx) !== null,
})

// データセットのページの右クリックのメニュー（行番号の外。ページのメニューの共通の行だけを出す）
export const DATASET_CONTEXT = kit.name("dataset-context")

// 行番号の右クリックのメニュー（引数は右クリックした行。選ぶまでにその行が消えていたら、何も変えずにトーストで知らせる）
export const DATASET_ROW_CONTEXT = kit.name("sheet-row-context")
const rowCommand = <const Id extends string>(
  id: Id,
  title: Title,
  run: (s: SheetState, table: DatasetTable, row: number) => Step | typeof STUCK,
  enabled: (s: SheetState, table: DatasetTable) => boolean,
) =>
  kit.defineCommand({
    id,
    title,
    performs: [PAGE_UPDATE],
    permissionScope: "opened-page",
    run: (ctx, a, { row }: { row: RowRef }) => {
      const at = sheetOf(ctx)
      if (!at || !enabled(at.s, at.table)) return
      const position = positionOf(at.s, at.table, row)
      if (position === ROW_GONE) a.showToast({ kind: "warn", message: kit.message("This row is no longer there") })
      else apply(ctx, a, at.page, run(at.s, at.table, position))
    },
    when: ctx => sheetOf(ctx) !== null,
    enabled: ctx => {
      const at = sheetOf(ctx)
      return at !== null && enabled(at.s, at.table)
    },
  })
const roomForRow = (s: SheetState, table: DatasetTable) => s.added === NO_ADDED && table.rows.length < MAX_ROWS
export const DATASET_ROW_ADD_ABOVE = rowCommand(
  "sheet-row-add-above",
  "Add row above",
  (s, t, row) => addRowAt(s, t, row),
  roomForRow,
)
export const DATASET_ROW_ADD_BELOW = rowCommand(
  "sheet-row-add-below",
  "Add row below",
  (s, t, row) => addRowAt(s, t, row + 1),
  roomForRow,
)
export const DATASET_ROW_REMOVE = rowCommand("sheet-row-remove", "Remove row", removeRowAt, () => true)

export const DATASET_SHEET_COMMANDS = [
  DATASET_SHEET_UP,
  DATASET_SHEET_DOWN,
  DATASET_SHEET_LEFT,
  DATASET_SHEET_RIGHT,
  DATASET_SHEET_NEXT,
  DATASET_SHEET_PREVIOUS,
  DATASET_SHEET_COMMIT_DOWN,
  DATASET_SHEET_COMMIT_UP,
  DATASET_SHEET_EDIT,
  DATASET_SHEET_CLEAR,
  DATASET_SHEET_CANCEL,
  DATASET_SHEET_TYPE,
  DATASET_SHEET_SELECT,
  DATASET_SHEET_PASTE,
  DATASET_SHEET_REPLACE,
  DATASET_SHEET_SETTLE,
  DATASET_ROW_ADD_ABOVE,
  DATASET_ROW_ADD_BELOW,
  DATASET_ROW_REMOVE,
]

const key = (id: string, k: string, command: string) =>
  kit.defineKey({ id, key: k, command: command as never, scope: DATASET_SHEET_KEY_SCOPE.id })

export const DATASET_SHEET_KEYS = [
  key("sheet-up-arrow", "ArrowUp", DATASET_SHEET_UP.id),
  key("sheet-down-arrow", "ArrowDown", DATASET_SHEET_DOWN.id),
  key("sheet-left-arrow", "ArrowLeft", DATASET_SHEET_LEFT.id),
  key("sheet-right-arrow", "ArrowRight", DATASET_SHEET_RIGHT.id),
  key("sheet-next-tab", "Tab", DATASET_SHEET_NEXT.id),
  key("sheet-previous-shift-tab", "Shift+Tab", DATASET_SHEET_PREVIOUS.id),
  key("sheet-commit-down-enter", "Enter", DATASET_SHEET_COMMIT_DOWN.id),
  key("sheet-commit-up-shift-enter", "Shift+Enter", DATASET_SHEET_COMMIT_UP.id),
  key("sheet-edit-f2", "F2", DATASET_SHEET_EDIT.id),
  key("sheet-clear-delete", "Delete", DATASET_SHEET_CLEAR.id),
  key("sheet-cancel-escape", "Escape", DATASET_SHEET_CANCEL.id),
  key("sheet-paste-mod-v", "Mod+V", DATASET_SHEET_PASTE.id),
]
