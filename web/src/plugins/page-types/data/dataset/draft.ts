// 書き換えている表（下書き）: セルは書いたままの文字で持ち、確定するときに列の型の値にする。
// 数の列のセルは、数として読める文字（空を 0 にする列なら空も）でなければ確定できない。列と行は、今の表から来た物だけが id を持つ（data-set がその id を保つ）
import { type ColumnType, cellText, MAX_CELL_CHARS, MAX_ROWS, type Table } from "./table"

export interface DraftColumn {
  id?: string
  name: string
  type: ColumnType
  required?: true // 数の列で、空のセルを許さない（無ければ空は 0）
}
// 列の型と、（数の列だけ）空を 0 にするか
export type ColumnKind = Pick<DraftColumn, "type" | "required">
export const kindOf = (c: ColumnKind): ColumnKind => ({
  type: c.type,
  ...(c.required === true ? { required: true as const } : {}),
})
// 列 c の型と空を 0 にするかを kind にする（文字の列にしても空を 0 にするかは覚えておく。data-set に渡す前に外す）
export function withKind<C extends ColumnKind>(c: C, kind: ColumnKind): C {
  const { required: _, ...rest } = c
  return { ...rest, ...kindOf(kind) } as C
}
interface DraftRow {
  id?: string
  cells: string[]
}
export interface Draft {
  columns: DraftColumn[]
  rows: DraftRow[]
}

// 3 桁ごとのカンマで区切った数（1,234・-12,345.6）
const GROUPED = /^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/

// 数として読める文字の値（前後の空白は除き、3 桁ごとの区切りのカンマは読み飛ばす。空や数でなければ null）
export function parseNumber(text: string): number | null {
  const t = text.trim()
  if (t === "") return null
  const n = Number(GROUPED.test(t) ? t.replaceAll(",", "") : t)
  return Number.isFinite(n) ? n : null
}

// 表の下書き（表が無ければ、列も行も無い）
export function toDraft(table: Table | undefined): Draft {
  if (!table) return { columns: [], rows: [] }
  return {
    columns: table.columns.map(c => ({ ...c })),
    rows: table.rows.map(r => ({ id: r.id, cells: r.cells.map(cellText) })),
  }
}

// 足した列・行のセルの初め: 空を 0 にする数の列は 0、ほかは空の文字
export const blank = (c: DraftColumn | undefined): string => (c?.type === "number" && c.required !== true ? "0" : "")

// 空のセルを 0 として決める列か（空を 0 にしない数の列でなければ）
const zeroWhenEmpty = (c: DraftColumn | undefined): boolean => c?.required !== true

// 列 c のセルとして確定できる文字か（文字の列はどれも。数の列は数として読める文字か、空を 0 にする列の空）
export const cellOk = (c: DraftColumn | undefined, text: string): boolean =>
  c?.type !== "number" || parseNumber(text) !== null || (text.trim() === "" && zeroWhenEmpty(c))

// どのセルも、列の型で確定できるか
const draftOk = (d: Draft): boolean => d.rows.every(r => r.cells.every((text, i) => cellOk(d.columns[i], text)))

export function addRow(d: Draft): Draft {
  return insertRow(d, d.rows.length)
}

// 行の位置 at に、空の行を挿す（後ろの行は 1 つずつ下がる。MAX_ROWS を超えるなら挿さない）
export function insertRow(d: Draft, at: number): Draft {
  if (d.rows.length >= MAX_ROWS) return d
  const row = { cells: d.columns.map(blank) }
  return { ...d, rows: [...d.rows.slice(0, at), row, ...d.rows.slice(at)] }
}

export function removeRow(d: Draft, row: number): Draft {
  return { ...d, rows: d.rows.filter((_, i) => i !== row) }
}

export function setCell(d: Draft, row: number, col: number, text: string): Draft {
  return {
    ...d,
    rows: d.rows.map((r, i) => (i === row ? { ...r, cells: r.cells.map((c, j) => (j === col ? text : c)) } : r)),
  }
}

// data-set に渡す列と行（確定できない下書きなら null）
export function draftArgs(
  d: Draft,
): { columns: DraftColumn[]; rows: { id?: string; cells: (string | number)[] }[] } | null {
  if (!draftOk(d)) return null
  return {
    columns: d.columns,
    rows: d.rows.map(r => ({
      ...(r.id ? { id: r.id } : {}),
      cells: r.cells.map((text, i) => (d.columns[i]?.type === "number" ? (parseNumber(text) ?? 0) : text)), // 空は 0
    })),
  }
}

// 列の設定の 1 行: 元の列の位置（足す列は null）・名前・型・空を許さないか
export interface ColumnPlan {
  from: number | null
  name: string
  type: ColumnType
  required?: true
}

// 列の設定を当てはめられない列: at は plan の位置。why は、数として読めないセルがある（not-numbers）か、行があるのに空を許さない列を足した（needs-cells）か
export interface ColumnRefusal {
  at: number
  why: "not-numbers" | "needs-cells"
}

// 下書きの表を、列の設定の並び plan にする（並べ替え・足す・消す・名前・型・空を許さないか）。足した列のセルは空（空を 0 にする数の列は 0）。
// 文字の列を数の列にするのは、そのどのセルも数として読めるときだけ。行があるうちは、空を許さない列は足せない（足した列のセルが空になる）
export function columnsApplied(d: Draft, plan: readonly ColumnPlan[]): Draft | ColumnRefusal {
  const notNumbers = plan.findIndex(
    p =>
      p.from !== null &&
      p.type === "number" &&
      d.columns[p.from]?.type !== "number" &&
      !d.rows.every(r => parseNumber(r.cells[p.from as number] ?? "") !== null),
  )
  if (notNumbers >= 0) return { at: notNumbers, why: "not-numbers" }
  const needsCells = plan.findIndex(p => p.from === null && p.type === "number" && p.required === true)
  if (needsCells >= 0 && d.rows.length > 0) return { at: needsCells, why: "needs-cells" }
  const columns: DraftColumn[] = plan.map(p => {
    const id = p.from === null ? undefined : d.columns[p.from]?.id
    return {
      ...(id ? { id } : {}),
      name: p.name,
      type: p.type,
      ...(p.type === "number" && p.required === true ? { required: true as const } : {}),
    }
  })
  // 列が無くなれば、行も無くす（列の無い表は持たない）
  const rows =
    columns.length === 0
      ? []
      : d.rows.map(r => ({
          ...r,
          cells: plan.map((p, i) => (p.from === null ? blank(columns[i]) : (r.cells[p.from] ?? ""))),
        }))
  return { columns, rows }
}

// 入っているセルに貼る文字: 文字 text の from から to までを貼った文字 pasted に替え、タブと改行は空白にする（セルにタブを入れると、表の文字のタブ区切りが崩れる）。
// 貼ったあとの文字（MAX_CELL_CHARS 字まで）と、貼った物の後ろの位置
export function pasteInCell(text: string, from: number, to: number, pasted: string): { text: string; caret: number } {
  const plain = pasted.replace(/\r\n|[\t\r\n]/g, " ")
  const done = (text.slice(0, from) + plain + text.slice(to)).slice(0, MAX_CELL_CHARS)
  return { text: done, caret: Math.min(from + plain.length, done.length) }
}

// タブ区切りの文字（表計算からコピーした物）を、行ごとのセルの並びに読む
export const parseTsv = (text: string): string[][] => parseSeparated(text, "\t")

// 区切りの文字 sep（タブかカンマ）で区切った文字を、行ごとのセルの並びに読む。ダブルクオートで囲んだセルは、中の改行・区切りと "" （" 1 つ）をそのまま読む。
// 末尾の改行 1 つは行の終わりとして読み、空の文字は行も無い
export function parseSeparated(text: string, sep: "\t" | ","): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let i = 0
  const src = text.replace(/\r\n?/g, "\n")
  while (i < src.length) {
    const ch = src[i] as string
    if (ch === '"' && cell === "") {
      // 囲んだセル: 次の " 1 つまで（"" は " 1 つ）
      let j = i + 1
      let quoted = ""
      for (; j < src.length; j++) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            quoted += '"'
            j++
          } else break
        } else quoted += src[j]
      }
      // 閉じた " のすぐ後がセルの終わりでなければ、囲みでなく、" から始まるただの文字として読む
      const next = src[j + 1]
      if (j < src.length && (next === undefined || next === sep || next === "\n")) {
        cell = quoted
        i = j + 1
        if (i >= src.length) break
        continue
      }
    }
    if (ch === sep) {
      row.push(cell)
      cell = ""
    } else if (ch === "\n") {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ""
    } else cell += ch
    i++
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

// 下書きの行 row・列 col を左上に、セルの並び grid を右下へ貼る（列の定義は変えず、列より右にはみ出すセルは捨てる。
// 下にはみ出す行は行を足して入れ、MAX_ROWS を超える分は捨てる。セルは MAX_CELL_CHARS 字まで）。貼った範囲の行と列の数も返す
export function pasteCells(
  d: Draft,
  at: { row: number; col: number },
  grid: readonly (readonly string[])[],
): { draft: Draft; rows: number; cols: number } {
  const height = Math.min(grid.length, MAX_ROWS - at.row)
  const widest = grid.slice(0, Math.max(0, height)).reduce((w, r) => Math.max(w, r.length), 0)
  const width = Math.min(widest, d.columns.length - at.col)
  if (width <= 0 || height <= 0) return { draft: d, rows: 0, cols: 0 }
  const rows = [...d.rows]
  while (rows.length < at.row + height) rows.push({ cells: d.columns.map(blank) })
  for (let r = 0; r < height; r++) {
    const target = rows[at.row + r] as DraftRow
    const cells = [...target.cells]
    for (let c = 0; c < width; c++) {
      const text = grid[r]?.[c]
      if (text !== undefined) cells[at.col + c] = text.slice(0, MAX_CELL_CHARS)
    }
    rows[at.row + r] = { ...target, cells }
  }
  return { draft: { ...d, rows }, rows: height, cols: width }
}
