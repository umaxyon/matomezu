// 表のインポート: データセットのページかデータの編集の上に重ねるモーダル（base の ModalForm）。貼り付けの的に Ctrl+V するか、CSV・TSV のファイルを選ぶと、
// すぐプレビューに出す（貼り直すと入れ替わる）。1 行目を列の名前にするか、列ごとの型と空を 0 にするかを選び、「取り込む」で開いた所が列と行を入れ替える（onApply。importing.ts）。
// 数の列で読めないセルと、空を 0 にしない列の空のセルは赤くする（strict なら取り込めない。でなければ取り込めて、データの編集の格子で直す）
import { type ClipboardEvent, useRef, useState } from "react"
import { useMessages } from "../../../../plugin-api/ui"
import { ModalForm, OneLineText, Problem, TextField } from "../../../base/ui"
import { kit } from "../kit"
import { ColumnTypeFields } from "./ColumnTypeFields"
import styles from "./DataDialog.module.css"
import {
  type ColumnKind,
  cellOk,
  type Draft,
  type DraftColumn,
  kindOf,
  parseSeparated,
  parseTsv,
  withKind,
} from "./draft"
import {
  decodeTableFile,
  fileSeparator,
  type ImportSource,
  importColumns,
  importedDraft,
  importSource,
} from "./importing"
import { MAX_CELL_CHARS } from "./table"

// 読んだ表と、プレビューで選んでいる列
interface Loaded {
  cells: string[][]
  src: ImportSource
  columns: DraftColumn[]
}

// 取り込む表に、列の型で決められないセルがあるか
function importedBad(l: Loaded): boolean {
  const d = importedDraft(l.src, l.columns)
  return !d.rows.every(r => r.cells.every((text, i) => cellOk(d.columns[i], text)))
}

// before は今の表（名前の同じ列は、その列の型を引き継ぐ）。onApply は取り込んだ表を当てはめる（閉じる）
export function ImportModal({
  before,
  strict,
  onApply,
  onClose,
}: {
  before: Draft
  strict: boolean
  onApply: (draft: Draft) => void
  onClose: () => void
}) {
  const t = useMessages(kit)
  const file = useRef<HTMLInputElement>(null)
  const [header, setHeader] = useState(true)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [unreadable, setUnreadable] = useState(false)
  // 表を読み直す（列の型と空を 0 にするかは、読み直した表から選び直す）
  const load = (cells: string[][], h: boolean) => {
    const src = importSource(cells, h)
    setLoaded(src.width > 0 ? { cells, src, columns: importColumns(before, src, n => t("Column {n}", { n })) } : null)
    setUnreadable(false)
  }
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault()
    load(parseTsv(e.clipboardData.getData("text/plain")), header)
  }
  const choose = async (f: File | undefined) => {
    if (!f) return
    try {
      load(parseSeparated(decodeTableFile(await f.arrayBuffer()), fileSeparator(f.name)), header)
    } catch {
      setLoaded(null)
      setUnreadable(true)
    }
  }
  const ok = () => {
    if (!loaded) return
    onApply(importedDraft(loaded.src, loaded.columns))
    onClose()
  }
  const dropped = loaded?.src.dropped
  return (
    <ModalForm
      title={t("Import table")}
      ok={t("Import")}
      cancel={t("Cancel")}
      ready={loaded !== null && !(strict && importedBad(loaded))}
      onOk={ok}
      onCancel={onClose}
      width={720}
    >
      <TextField
        className={styles.pasteTarget}
        aria-label={t("Paste a table here (Ctrl+V)")}
        placeholder={t("Paste a table here (Ctrl+V)")}
        value=""
        onChange={() => {}}
        onPaste={paste}
      />
      <div className={styles.importBar}>
        <label className={styles.zero}>
          <input
            type="checkbox"
            checked={header}
            onChange={e => {
              setHeader(e.target.checked)
              if (loaded) load(loaded.cells, e.target.checked)
            }}
          />
          {t("First row is column names")}
        </label>
        <button type="button" className={styles.add} onClick={() => file.current?.click()}>
          {t("Choose a file…")}
        </button>
        <input
          ref={file}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
          hidden
          onChange={e => {
            void choose(e.target.files?.[0])
            e.target.value = ""
          }}
        />
      </div>
      {unreadable && <Problem>{t("Cannot read the file")}</Problem>}
      {loaded && (
        <Preview
          loaded={loaded}
          onColumn={(i, kind) =>
            setLoaded({
              ...loaded,
              columns: loaded.columns.map((c, j) => (j === i ? withKind(c, kind) : c)),
            })
          }
        />
      )}
      {strict && loaded && importedBad(loaded) && <Problem>{t("Some cells are not numbers")}</Problem>}
      {dropped && (dropped.rows > 0 || dropped.columns > 0 || dropped.cells > 0) && (
        <p className={styles.dropped}>
          {t("Over the limits, left out:")}
          {dropped.rows > 0 && <span>{t("{n} rows at the bottom", { n: dropped.rows })}</span>}
          {dropped.columns > 0 && <span>{t("{n} columns on the right", { n: dropped.columns })}</span>}
          {dropped.cells > 0 && (
            <span>{t("text after {max} characters in {n} cells", { n: dropped.cells, max: MAX_CELL_CHARS })}</span>
          )}
        </p>
      )}
    </ModalForm>
  )
}

// プレビュー: 列の頭に名前・型・空を 0 にするか、下に全部の行（列の型で読めないセルは赤い）
function Preview({ loaded, onColumn }: { loaded: Loaded; onColumn: (i: number, kind: ColumnKind) => void }) {
  const { src, columns } = loaded
  return (
    <div className={`${styles.grid} ${styles.preview}`}>
      <table>
        <thead>
          <tr>
            <th className={styles.corner} />
            {columns.map((c, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 列は読んだ表の位置で決まる
              <th key={i} className={styles.head}>
                <OneLineText text={c.name} className={styles.name} />
                <ColumnTypeFields kind={kindOf(c)} label={c.name} onChange={kind => onColumn(i, kind)} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {src.rows.map((cells, r) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 行は読んだ表の位置で決まる
            <tr key={r}>
              <th scope="row" className={styles.rowHead}>
                {r + 1}
              </th>
              {cells.map((text, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: セルは列の位置で決まる
                <td key={i} data-type={columns[i]?.type} aria-invalid={!cellOk(columns[i], text)}>
                  <OneLineText text={text} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
