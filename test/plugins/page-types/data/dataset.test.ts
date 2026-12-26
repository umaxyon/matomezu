import { describe, expect, test } from "bun:test"
import type { CommandContext } from "../../../../web/src/plugin-api"
import { DATASET } from "../../../../web/src/plugins/page-types/data/dataset"
import {
  DATASET_ROW_ADD_ABOVE,
  DATASET_ROW_ADD_BELOW,
} from "../../../../web/src/plugins/page-types/data/dataset/commands"
import { editedTable } from "../../../../web/src/plugins/page-types/data/dataset/input"
import {
  addRowAt,
  cancel,
  clear,
  moveDown,
  moveNext,
  NO_ADDED,
  paste,
  removeRowAt,
  type SheetState,
  STUCK,
  select,
  settle,
  startSheet,
  typed,
} from "../../../../web/src/plugins/page-types/data/dataset/sheet"
import { type DatasetTable, MAX_ROWS } from "../../../../web/src/plugins/page-types/data/dataset/table"

const ids = () => {
  let n = 0
  return () => `n${++n}`
}

const TABLE: DatasetTable = {
  columns: [
    { id: "c1", name: "月", type: "text" },
    { id: "c2", name: "売上", type: "number", required: true },
    { id: "c3", name: "数", type: "number" },
  ],
  rows: [
    { id: "r1", cells: ["1月", 10, 1] },
    { id: "r2", cells: ["2月", 20, 2] },
  ],
}

describe("editedTable（行の差分）", () => {
  test("消し → 置き換え → 足しの順に当て、足した行の id を返す", () => {
    const done = editedTable(
      TABLE,
      {
        removeRows: ["r1"],
        setRows: [{ id: "r2", cells: ["2月", 25, 2] }],
        addRows: [{ at: 0, cells: ["0月", 5, 0] }],
      },
      ids(),
    )
    expect(done).toEqual({
      table: {
        columns: TABLE.columns,
        rows: [
          { id: "n1", cells: ["0月", 5, 0] },
          { id: "r2", cells: ["2月", 25, 2] },
        ],
      },
      added: ["n1"],
    })
  })
  test("末尾を越えた位置は末尾に足す", () => {
    const done = editedTable(TABLE, { addRows: [{ at: 9, cells: ["3月", 30, 3] }] }, ids())
    expect("table" in done && done.table.rows.map(r => r.id)).toEqual(["r1", "r2", "n1"])
  })
  test("無い行・重ねた行・列に合わないセルは断る", () => {
    expect(editedTable(TABLE, { removeRows: ["x"] }, ids())).toEqual({ declined: "row x is not in the table now" })
    expect(editedTable(TABLE, { removeRows: ["r1"], setRows: [{ id: "r1", cells: ["a", 1, 1] }] }, ids())).toEqual({
      declined: "row r1 is named twice",
    })
    expect("declined" in editedTable(TABLE, { addRows: [{ cells: ["a", "b", 1] }] }, ids())).toBe(true)
  })
})

describe("データセットのページのフィールド", () => {
  const ways = DATASET.pageFieldsInput
  test("作るときは id 無しで受け、振った列と行の id を返す", () => {
    const done = ways.add.write(
      {},
      { columns: [{ name: "a", type: "text" }], rows: [{ cells: ["x"] }, { cells: ["y"] }] },
      ids(),
    )
    expect(done).toEqual({
      fields: {
        table: {
          columns: [{ id: "n1", name: "a", type: "text" }],
          rows: [
            { id: "n2", cells: ["x"] },
            { id: "n3", cells: ["y"] },
          ],
        },
      },
      result: { columns: ["n1"], rows: ["n2", "n3"] },
    })
  })
  test("直すときは丸ごとか行の差分で、両方は断る", () => {
    const page = { table: TABLE }
    const whole = ways.update.write(
      page,
      { columns: [{ id: "c1", name: "月", type: "text" }], rows: [{ id: "r2", cells: ["b"] }] },
      ids(),
    )
    expect("fields" in whole && (whole.fields.table as DatasetTable).rows).toEqual([{ id: "r2", cells: ["b"] }])
    const diff = ways.update.write(page, { addRows: [{ cells: ["3月", 30, 3] }] }, ids())
    expect("result" in diff && diff.result).toEqual({ rows: ["n1"] })
    const both = ways.update.write(page, { columns: [], rows: [], removeRows: ["r1"] }, ids())
    expect("declined" in both).toBe(true)
  })
  test("表の無いページは、列の無い表として直す（列が無ければ行を足せない）", () => {
    expect("declined" in ways.update.write({}, { addRows: [{ cells: [] }] }, ids())).toBe(true)
    const whole = ways.update.write({}, { columns: [{ name: "a", type: "text" }], rows: [{ cells: ["x"] }] }, ids())
    expect("fields" in whole && (whole.fields.table as DatasetTable).rows).toEqual([{ id: "n2", cells: ["x"] }])
  })
})

const at = (row: number, col: number, s: Partial<SheetState> = {}): SheetState => ({
  ...startSheet("p"),
  cell: { row, col },
  ...s,
})

describe("データセットの格子", () => {
  test("書いた字はセルを決めるときに、その行の setRows で書く（変えていなければ書かない）", () => {
    expect(settle(typed(at(1, 1), "1,234"), TABLE)).toEqual({
      sheet: at(1, 1),
      edits: { setRows: [{ id: "r2", cells: ["2月", 1234, 2] }] },
    })
    expect(settle(typed(at(1, 1), "20"), TABLE)).toEqual({ sheet: at(1, 1) })
  })
  test("読めない字・空を許さない列の空は決められず、動かない。Escape で戻す", () => {
    const bad = typed(at(0, 1), "abc")
    expect(select(bad, TABLE, 1, 1)).toBe(STUCK)
    expect(settle(typed(at(0, 1), ""), TABLE)).toBe(STUCK)
    expect(cancel(bad, TABLE)).toEqual(at(0, 1))
    // 空を 0 にする列の空は 0
    expect(settle(typed(at(0, 2), ""), TABLE)).toMatchObject({
      edits: { setRows: [{ id: "r1", cells: ["1月", 10, 0] }] },
    })
  })
  test("最後の行での Enter は画面だけの行を足し、何も書かずに離れると消える", () => {
    const down = moveDown(at(1, 0), TABLE, false)
    if (down === STUCK) throw new Error("stuck")
    expect(down.sheet.added).toEqual({ at: 2, cells: ["", "", "0"], auto: true })
    expect(down.sheet.cell).toEqual({ row: 2, col: 0 })
    const up = select(down.sheet, TABLE, 0, 0)
    expect(up !== STUCK && up.sheet.added).toBe(NO_ADDED)
  })
  test("足した行は、空を許さない列が埋まるまで書かず、埋まったら addRows で書く", () => {
    const down = moveDown(at(1, 0), TABLE, false)
    if (down === STUCK) throw new Error("stuck")
    const first = moveNext(typed(down.sheet, "3月"), TABLE, false)
    if (first === STUCK) throw new Error("stuck")
    expect(first.edits).toBeUndefined()
    expect(first.sheet.added).toEqual({ at: 2, cells: ["3月", "", "0"], auto: false })
    // 書いた行は、離れても残る
    const away = select(first.sheet, TABLE, 0, 0)
    expect(away !== STUCK && away.sheet.added !== NO_ADDED).toBe(true)
    const filled = settle(typed(first.sheet, "30"), TABLE)
    expect(filled).toEqual({
      sheet: { ...first.sheet, added: NO_ADDED },
      edits: { addRows: [{ at: 2, cells: ["3月", 30, 0] }] },
    })
  })
  test("右クリックで足す行は、空を許さない列が無ければすぐ書く", () => {
    const loose: DatasetTable = { columns: [TABLE.columns[0], TABLE.columns[2]] as DatasetTable["columns"], rows: [] }
    expect(addRowAt(at(0, 0), loose, 0)).toMatchObject({ edits: { addRows: [{ at: 0, cells: ["", 0] }] } })
    const held = addRowAt(at(0, 0), TABLE, 1)
    expect(held !== STUCK && [held.edits, held.sheet.added]).toEqual([
      undefined,
      { at: 1, cells: ["", "", "0"], auto: false },
    ])
  })
  test("右クリックで上下に行を足せるのは MAX_ROWS に達するまで", () => {
    const sheet = startSheet("p")
    for (const count of [MAX_ROWS - 1, MAX_ROWS]) {
      const rows = Array.from({ length: count }, (_, i) => ({ id: `r${i}`, cells: ["月", 10, 1] }))
      const table = { columns: TABLE.columns, rows }
      const ctx = {
        page: { id: sheet.page, type: DATASET.id, table },
        pluginState: () => sheet,
      } as unknown as CommandContext
      expect(DATASET_ROW_ADD_ABOVE.enabled?.(ctx)).toBe(count < MAX_ROWS)
      expect(DATASET_ROW_ADD_BELOW.enabled?.(ctx)).toBe(count < MAX_ROWS)
      expect(addRowAt(sheet, table, 0) === STUCK).toBe(count === MAX_ROWS)
    }
  })
  test("行の消しは removeRows、足した行なら捨てる", () => {
    expect(removeRowAt(at(1, 0), TABLE, 0)).toMatchObject({ edits: { removeRows: ["r1"] } })
    const held = at(2, 0, { added: { at: 2, cells: ["", "", "0"], auto: false } })
    expect(removeRowAt(held, TABLE, 2)).toEqual({ sheet: { ...held, added: NO_ADDED, cell: { row: 1, col: 0 } } })
  })
  test("Delete は空にして決め、決められなければ空のまま入っている", () => {
    expect(clear(at(0, 2), TABLE).edits).toEqual({ setRows: [{ id: "r1", cells: ["1月", 10, 0] }] })
    expect(clear(at(0, 1), TABLE)).toEqual({ sheet: typed(at(0, 1), "") })
  })
  test("貼り付けは書き換わる行を setRows、はみ出す行を addRows で 1 度に書き、読めない字があれば貼らない", () => {
    expect(
      paste(at(1, 1), TABLE, [
        ["21", "3"],
        ["30", "4"],
      ]),
    ).toEqual({
      sheet: at(1, 1),
      edits: { setRows: [{ id: "r2", cells: ["2月", 21, 3] }], addRows: [{ at: 2, cells: ["", 30, 4] }] },
    })
    expect(paste(at(0, 1), TABLE, [["x"]])).toBe("not-numbers")
  })
  test("書きかけのセルがあるまま右クリックで行を足すと、決めた行と足す行を 1 回で書く", () => {
    const loose: DatasetTable = {
      columns: [TABLE.columns[0], TABLE.columns[2]] as DatasetTable["columns"],
      rows: [{ id: "r1", cells: ["a", 1] }],
    }
    expect(addRowAt(typed(at(0, 0), "b"), loose, 1)).toMatchObject({
      edits: { setRows: [{ id: "r1", cells: ["b", 1] }], addRows: [{ at: 1, cells: ["", 0] }] },
    })
  })
  test("足した行より上の行を消すと、足した行も 1 つ上がる", () => {
    const held = at(0, 0, { added: { at: 2, cells: ["3月", "", "0"], auto: false } })
    const done = removeRowAt(held, TABLE, 0)
    expect(done !== STUCK && [done.edits, done.sheet.added]).toEqual([
      { removeRows: ["r1"] },
      { at: 1, cells: ["3月", "", "0"], auto: false },
    ])
  })
  test("書きかけの字は、行を消す前に決めて同じ 1 回で書く（決められなければ消さない）", () => {
    expect(removeRowAt(typed(at(1, 1), "25"), TABLE, 0)).toMatchObject({
      edits: { setRows: [{ id: "r2", cells: ["2月", 25, 2] }], removeRows: ["r1"] },
    })
    expect(removeRowAt(typed(at(1, 1), "x"), TABLE, 0)).toBe(STUCK)
  })
  test("貼っても何も変わらなければ書かない。埋まっていない足した行があれば貼らない", () => {
    expect(paste(at(0, 1), TABLE, [["10"]])).toEqual({ sheet: at(0, 1) })
    const held = at(0, 0, { added: { at: 2, cells: ["", "", "0"], auto: false } })
    expect(paste(held, TABLE, [["x月"]])).toBe("added-unfilled")
  })
  test("入っていないときの Escape は、何も書いていない足した行だけ捨てる", () => {
    const empty = at(2, 0, { added: { at: 2, cells: ["", "", "0"], auto: false } })
    expect(cancel(empty, TABLE)).toEqual({ ...empty, added: NO_ADDED, cell: { row: 1, col: 0 } })
    const written = at(2, 0, { added: { at: 2, cells: ["3月", "", "0"], auto: false } })
    expect(cancel(written, TABLE)).toEqual(written)
  })
  test("足した行を消すときは、その行で書いている字を決めずに行ごと捨てる", () => {
    const held = typed(at(2, 1, { added: { at: 2, cells: ["3月", "", "0"], auto: false } }), "30")
    expect(removeRowAt(held, TABLE, 2)).toEqual({
      sheet: { ...held, entered: "none", text: "", added: NO_ADDED, cell: { row: 1, col: 1 } },
    })
    expect(removeRowAt(typed(held, "x"), TABLE, 2)).not.toBe(STUCK)
  })
  test("決めて書く足した行より上の行を消すと、足す位置も 1 つ上がる", () => {
    const held = typed(at(2, 1, { added: { at: 2, cells: ["3月", "", "0"], auto: false } }), "30")
    expect(removeRowAt(held, TABLE, 0)).toMatchObject({
      edits: { addRows: [{ at: 1, cells: ["3月", 30, 0] }], removeRows: ["r1"] },
    })
  })
  test("はみ出して足す行が埋まらない貼り付けは、足した行のせいにしない", () => {
    expect(paste(at(1, 0), TABLE, [["a"], ["b"]])).toBe("not-numbers")
  })
})
