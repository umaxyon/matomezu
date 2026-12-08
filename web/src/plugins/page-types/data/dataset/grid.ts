// データの編集の格子: 書き換えている下書き（表・軸・文字）と、選んだセル・入り方を、スクリーンのプラグイン状態 DATA_GRID に置き（ダイアログのビューが描き、セルの文字を書く）、
// 選んだセルの入力Form が名乗るキーの範囲 DATA_GRID_KEY_SCOPE のキーで、選んだセルを動かす・入る・決める・戻す。
// セルは 2 つの状態: 選んだだけ（矢印・Tab・Enter で動く）と、入った（そのセルだけ書ける）。入り方は、打って入った（typed。矢印で決めて移る）と、今の文字のまま入った（edit。F2・ダブルクリック。矢印は文字の中を動く）。
// 最後の行で Enter・Tab を押すと行を足す。選んだセルの Delete は中を消す。入っている間の Escape は入る前の文字に戻し、入っていないときの Escape は、書き換えていれば閉じる前に確かめ、
// 書き換えていなければダイアログを閉じる（土台の dialog の範囲の Escape に任せる）。Mod+Enter でダイアログを決める
import { NO_DIALOG, NO_STATE, type ScreenCommandContext } from "../../../../plugin-api"
import { type AxesDraft, axesWithoutRow, axesWithRow, togglePicked } from "../chart/axes-draft"
import { DATA_EDIT_DIALOG, type DataTextDraft } from "../chart/data"
import { kit } from "../kit"
import { type Draft, insertRow, removeRow, setCell } from "./draft"
import { MAX_ROWS } from "./table"

// 入り方: 入っていない・打って入った・今の文字のまま入った
type Entered = "none" | "typed" | "edit"

export interface GridState {
  item: string // 書き換えているデータの id
  draft: Draft
  axes: AxesDraft
  text: DataTextDraft
  changed: boolean // 開いてから書き換えたか（入っていないときの Escape で確かめる）
  cell: { row: number; col: number } // 選んだセル（行も列も無ければ 0, 0）
  entered: Entered
  before: string // 入る前のセルの文字（Escape で戻す）
  closing: boolean // 書き換えたまま閉じるかを確かめている間
}

export const DATA_GRID = kit.definePluginStateOf<GridState>()({ id: "grid", scope: "screen" })

// 選んだセルの入力Form が名乗る範囲（ダイアログの中なので、スクリーンから呼ぶコマンドの範囲）
export const DATA_GRID_KEY_SCOPE = kit.defineKeyScope({ id: "grid", title: "Data cells", commandsFrom: "screen" })

// 開いたときの格子: 下書きは今の表から、選んだセルは左上
export const startGrid = (item: string, draft: Draft, axes: AxesDraft, text: DataTextDraft): GridState => ({
  item,
  draft,
  axes,
  text,
  changed: false,
  cell: { row: 0, col: 0 },
  entered: "none",
  before: "",
  closing: false,
})

// 開いているデータの編集の格子（無ければ null）
function gridOf(ctx: ScreenCommandContext): GridState | null {
  if (ctx.dialog === NO_DIALOG || ctx.dialog.id !== DATA_EDIT_DIALOG.id) return null
  const grid = ctx.pluginState(DATA_GRID)
  return grid === NO_STATE || grid.draft.rows.length === 0 ? null : grid
}

// 選んだセルを (row, col) にする（表の中に収め、入っていればその文字で決める）
export const selectCell = (g: GridState, row: number, col: number): GridState => ({
  ...g,
  cell: {
    row: Math.max(0, Math.min(row, g.draft.rows.length - 1)),
    col: Math.max(0, Math.min(col, g.draft.columns.length - 1)),
  },
  entered: "none",
  closing: false,
})

// 下書き（表・軸・文字）を書き換えた
export const edited = (g: GridState, next: Partial<Pick<GridState, "draft" | "axes" | "text">>): GridState => ({
  ...g,
  ...next,
  changed: true,
})

// 行 row の項目の文字を出すかを入れ替える
export const withPicked = (g: GridState, row: number): GridState => edited(g, { axes: togglePicked(g.axes, row) })

// 列の設定を当てはめた表と軸にする（列があれば、足した行に打てるよう行を 1 つは持つ。選んだセルは表の中に収める）
export function withColumns(g: GridState, applied: { draft: Draft; axes: AxesDraft }): GridState {
  const { draft, axes } = applied
  const rows = draft.columns.length > 0 && draft.rows.length === 0 ? insertRow(draft, 0) : draft
  return selectCell(edited(g, { draft: rows, axes }), g.cell.row, g.cell.col)
}

// 行の位置 at に空の行を挿す（後ろの行の印と、選んだセルを 1 つ下げる。MAX_ROWS なら挿さない）
export function withRowAt(g: GridState, at: number): GridState {
  if (g.draft.rows.length >= MAX_ROWS) return g
  const row = g.cell.row >= at ? g.cell.row + 1 : g.cell.row
  return { ...g, draft: insertRow(g.draft, at), axes: axesWithRow(g.axes, at), changed: true, cell: { ...g.cell, row } }
}

// 行 at を消す（列があって行が 1 つも無くならないよう、最後の 1 行は消さない）
export function withoutRow(g: GridState, at: number): GridState {
  if (g.draft.rows.length <= 1) return g
  const next = {
    ...g,
    draft: removeRow(g.draft, at),
    axes: axesWithoutRow(g.axes, at),
    changed: true,
    entered: "none" as const,
  }
  return selectCell(next, g.cell.row > at ? g.cell.row - 1 : g.cell.row, g.cell.col)
}

// 下（up なら上）へ動く。下の端なら行を足して動く（MAX_ROWS なら動かない）
export function moveDown(g: GridState, up: boolean): GridState {
  const { row, col } = g.cell
  if (up) return selectCell(g, row - 1, col)
  const last = row === g.draft.rows.length - 1
  return selectCell(last ? withRowAt(g, row + 1) : g, row + 1, col)
}

// 右（back なら左）へ動く。行の端なら次（前）の行の端へ。最後のセルなら行を足して次の行の初めへ
export function moveNext(g: GridState, back: boolean): GridState {
  const { row, col } = g.cell
  const cols = g.draft.columns.length
  if (back) return col > 0 ? selectCell(g, row, col - 1) : selectCell(g, row - 1, cols - 1)
  if (col < cols - 1) return selectCell(g, row, col + 1)
  const last = row === g.draft.rows.length - 1
  return selectCell(last ? withRowAt(g, row + 1) : g, row + 1, 0)
}

// 選んだセルの文字
const cellTextOf = (g: GridState): string => g.draft.rows[g.cell.row]?.cells[g.cell.col] ?? ""

// 選んだセルの文字を text にする（入っていなければ、打って入る）
export function typed(g: GridState, text: string): GridState {
  const entering = g.entered === "none"
  return {
    ...g,
    draft: setCell(g.draft, g.cell.row, g.cell.col, text),
    changed: true,
    entered: entering ? "typed" : g.entered,
    before: entering ? cellTextOf(g) : g.before,
  }
}

// 選んだセルに、今の文字のまま入る（F2・ダブルクリック）
export const enterCell = (g: GridState): GridState => ({ ...g, entered: "edit", before: cellTextOf(g) })

type Run = (g: GridState) => GridState

// 格子を run で変えるコマンド（when が合うときだけ出す）
function gridCommand(
  id: string,
  title: Parameters<typeof kit.defineScreenCommand>[0]["title"],
  when: (g: GridState) => boolean,
  run: Run,
) {
  return kit.defineScreenCommand({
    id,
    title,
    run: (ctx, a) => {
      const g = gridOf(ctx)
      if (g && when(g)) a.updatePluginState(DATA_GRID, () => run(g))
    },
    when: ctx => {
      const g = gridOf(ctx)
      return g !== null && when(g)
    },
  })
}

const notEditing = (g: GridState) => g.entered !== "edit"
const always = () => true
const outside = (g: GridState) => g.entered === "none"

export const DATA_GRID_UP = gridCommand("grid-up", "Cell above", notEditing, g =>
  selectCell(g, g.cell.row - 1, g.cell.col),
)
export const DATA_GRID_DOWN = gridCommand("grid-down", "Cell below", notEditing, g =>
  selectCell(g, g.cell.row + 1, g.cell.col),
)
export const DATA_GRID_LEFT = gridCommand("grid-left", "Cell to the left", notEditing, g =>
  selectCell(g, g.cell.row, g.cell.col - 1),
)
export const DATA_GRID_RIGHT = gridCommand("grid-right", "Cell to the right", notEditing, g =>
  selectCell(g, g.cell.row, g.cell.col + 1),
)
export const DATA_GRID_NEXT = gridCommand("grid-next", "Next cell", always, g => moveNext(g, false))
// 最初のセルの Shift+Tab は出さない（焦点が格子の外へ出られるように）
export const DATA_GRID_PREVIOUS = gridCommand(
  "grid-previous",
  "Previous cell",
  g => g.cell.row > 0 || g.cell.col > 0,
  g => moveNext(g, true),
)
export const DATA_GRID_COMMIT_DOWN = gridCommand("grid-commit-down", "Confirm and go down", always, g =>
  moveDown(g, false),
)
export const DATA_GRID_COMMIT_UP = gridCommand("grid-commit-up", "Confirm and go up", always, g => moveDown(g, true))
export const DATA_GRID_EDIT = gridCommand("grid-edit", "Edit cell", outside, enterCell)
export const DATA_GRID_CLEAR = gridCommand("grid-clear", "Clear cell", outside, g => ({
  ...g,
  draft: setCell(g.draft, g.cell.row, g.cell.col, ""),
  changed: true,
}))
// 入っていれば入る前の文字に戻し、入っていなければ閉じる前に確かめる（書き換えていなければ出さず、ダイアログの Escape に任せる）
export const DATA_GRID_CANCEL = gridCommand(
  "grid-cancel",
  "Cancel cell",
  g => g.entered !== "none" || g.changed,
  g =>
    g.entered !== "none"
      ? { ...g, draft: setCell(g.draft, g.cell.row, g.cell.col, g.before), entered: "none" }
      : { ...g, closing: true },
)

// 行番号の右クリックのメニュー（引数は右クリックした行の位置）
export const DATA_ROW_CONTEXT = kit.name("row-context")
const rowCommand = (
  id: string,
  title: Parameters<typeof kit.defineScreenCommand>[0]["title"],
  run: (g: GridState, row: number) => GridState,
  enabled: (g: GridState) => boolean,
) =>
  kit.defineScreenCommand({
    id,
    title,
    run: (ctx, a, { row }: { row: number }) => {
      const g = gridOf(ctx)
      if (g && enabled(g)) a.updatePluginState(DATA_GRID, () => run(g, row))
    },
    when: ctx => gridOf(ctx) !== null,
    enabled: ctx => {
      const g = gridOf(ctx)
      return g !== null && enabled(g)
    },
  })
const roomForRow = (g: GridState) => g.draft.rows.length < MAX_ROWS
export const DATA_ROW_ADD_ABOVE = rowCommand(
  "row-add-above",
  "Add row above",
  (g, row) => withRowAt(g, row),
  roomForRow,
)
export const DATA_ROW_ADD_BELOW = rowCommand(
  "row-add-below",
  "Add row below",
  (g, row) => withRowAt(g, row + 1),
  roomForRow,
)
export const DATA_ROW_REMOVE = rowCommand("row-remove", "Remove row", withoutRow, g => g.draft.rows.length > 1)

export const DATA_GRID_COMMANDS = [
  DATA_GRID_UP,
  DATA_GRID_DOWN,
  DATA_GRID_LEFT,
  DATA_GRID_RIGHT,
  DATA_GRID_NEXT,
  DATA_GRID_PREVIOUS,
  DATA_GRID_COMMIT_DOWN,
  DATA_GRID_COMMIT_UP,
  DATA_GRID_EDIT,
  DATA_GRID_CLEAR,
  DATA_GRID_CANCEL,
  DATA_ROW_ADD_ABOVE,
  DATA_ROW_ADD_BELOW,
  DATA_ROW_REMOVE,
]

const key = (id: string, k: string, command: string) =>
  kit.defineKey({ id, key: k, command: command as never, scope: DATA_GRID_KEY_SCOPE.id })

export const DATA_GRID_KEYS = [
  key("grid-up-arrow", "ArrowUp", DATA_GRID_UP.id),
  key("grid-down-arrow", "ArrowDown", DATA_GRID_DOWN.id),
  key("grid-left-arrow", "ArrowLeft", DATA_GRID_LEFT.id),
  key("grid-right-arrow", "ArrowRight", DATA_GRID_RIGHT.id),
  key("grid-next-tab", "Tab", DATA_GRID_NEXT.id),
  key("grid-previous-shift-tab", "Shift+Tab", DATA_GRID_PREVIOUS.id),
  key("grid-commit-down-enter", "Enter", DATA_GRID_COMMIT_DOWN.id),
  key("grid-commit-up-shift-enter", "Shift+Enter", DATA_GRID_COMMIT_UP.id),
  key("grid-edit-f2", "F2", DATA_GRID_EDIT.id),
  key("grid-clear-delete", "Delete", DATA_GRID_CLEAR.id),
  key("grid-cancel-escape", "Escape", DATA_GRID_CANCEL.id),
  // ダイアログを決める（base のコマンド）
  key("grid-submit-mod-enter", "Mod+Enter", "@matomezu/base:dialog-submit"),
]
