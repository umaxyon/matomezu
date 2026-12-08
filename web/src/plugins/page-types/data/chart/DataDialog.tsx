// データの編集のダイアログ: 表を表計算のように書き換え（DataGrid）、確定で表を丸ごと入れ替える（アクション data-set）。書き換えている下書きと選んだセルは、スクリーンのプラグイン状態 DATA_GRID
// （grid.ts。開くときに今の表から作り、閉じるときに消す）。列の名前・型・足し消し・並べ替えは、格子の上の「列の設定…」か列の名前のダブルクリックで開く列の設定（ColumnsModal）で変える。
// 「インポート…」で、貼った表や CSV・TSV のファイルから列と行を丸ごと入れ替える（ImportModal）。
// 上でキャプション・本文と文字の置き場所（TextFields）、見た目（表・棒・折れ線・円・散布図）と軸（AxesFields）を選ぶ。軸の列は下書きの列から選ぶ。
// 数の列に数でない文字や空（空を 0 にしない列）のセルがあれば、確定を押せない。置けない（紙からはみ出すなど）ときは閉じずに理由を出す。
// 書き換えたあとに格子で Escape を押すと、捨てて閉じるかを確かめる
import { useEffect, useId, useState } from "react"
import { NO_ITEM, NO_STATE, type UnfinishedOn } from "../../../../plugin-api"
import {
  type DialogProps,
  useHoldUnfinished,
  useItem,
  useMessages,
  usePerform,
  usePluginState,
  useResetPluginState,
  useSetPluginState,
} from "../../../../plugin-api/ui"
import { ActionButton, Confirm, Dialog, Form, Problem } from "../../../base/ui"
import { ColumnsModal } from "../dataset/ColumnsModal"
import styles from "../dataset/DataDialog.module.css"
import { DataGrid } from "../dataset/DataGrid"
import { addRow, draftArgs, toDraft } from "../dataset/draft"
import { DATA_GRID, edited, type GridState, startGrid, withColumns } from "../dataset/grid"
import { ImportModal } from "../dataset/ImportModal"
import { MAX_ROWS } from "../dataset/table"
import { kit } from "../kit"
import { AxesFields } from "./AxesFields"
import { DATA_SET } from "./actions"
import { applyColumns, axesOk, axesProps, importedAxes, toAxesDraft } from "./axes-draft"
import { DATA, type DataTextDraft } from "./data"
import { TextFields } from "./TextFields"

export function EditDataDialog({ args, onClose }: DialogProps<{ page: string; item: string }>) {
  const placed = useItem(args.page, args.item, DATA.id)
  const perform = usePerform()
  const grid = usePluginState(kit, DATA_GRID)
  const set = useSetPluginState(kit, DATA_GRID)
  const reset = useResetPluginState(kit, DATA_GRID)
  const fresh = grid !== NO_STATE && grid.item === args.item
  // 開いたら、開いたときの表から下書きを作り（開いている間の表の変わりで、書き換えている下書きを置き直さない）、閉じたら消す
  const [start] = useState(() =>
    placed === NO_ITEM
      ? null
      : startGrid(args.item, toDraft(placed.table), toAxesDraft(placed.props, placed.table), textDraftOf(placed.props)),
  )
  useEffect(() => {
    if (start) set(start)
  }, [start, set])
  useEffect(() => () => reset(), [reset])
  if (placed === NO_ITEM || !fresh) return null
  // 表と一緒に、見た目・文字・軸を書く（表の見た目なら、大きさが表と文字に合う。軸は列と行の位置で書く）
  const save = (g: GridState) => {
    const setArgs = draftArgs(g.draft)
    if (!setArgs) return false
    const done = perform(
      DATA_SET.id,
      { item: args.item, ...setArgs, props: { ...g.text, ...axesProps(g.axes) } },
      { page: args.page },
    )
    if (done.ok) onClose()
    return done.ok
  }
  return (
    <DataDialog
      grid={grid}
      set={set}
      startBody={placed.props.body ?? ""}
      body={{ on: { page: args.page }, form: `${args.item}:body` }}
      onSubmit={save}
      onClose={onClose}
    />
  )
}

// 文字の領域の項目の下書き
const textDraftOf = (p: DataTextDraft): DataTextDraft => ({
  caption: p.caption,
  rule: p.rule,
  body: p.body,
  captionAlign: p.captionAlign,
  bodyAlign: p.bodyAlign,
  textAt: p.textAt,
})

function DataDialog({
  grid,
  set,
  startBody,
  body,
  onSubmit,
  onClose,
}: {
  grid: GridState
  set: (g: GridState) => void
  startBody: string
  body: { on: UnfinishedOn; form: string } // 本文を書きかけ置き場に預ける所（窓を読み直したあと、同じダイアログを開くと戻る）
  onSubmit: (g: GridState) => boolean // 決められたか
  onClose: () => void
}) {
  const t = useMessages(kit)
  const form = useId()
  const [problem, setProblem] = useState(false) // 紙に収まらず決められなかった
  const [columnsOpen, setColumnsOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const { draft, axes, text } = grid
  const change = (next: Parameters<typeof edited>[1]) => {
    set(edited(grid, next))
    setProblem(false)
  }
  useHoldUnfinished(kit, body, startBody, text.body ?? "", restored => change({ text: { ...text, body: restored } }))
  // 列が無ければ表は無いので、軸は見ない
  const ok = draftArgs(draft) !== null && (draft.columns.length === 0 || axesOk(axes, draft))
  return (
    <Dialog
      title={t("Edit data")}
      width={760}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ok}>
            {t("OK")}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready={ok} onSubmit={() => setProblem(!onSubmit(grid))}>
        <TextFields text={text} onChange={next => change({ text: next })} />
        <AxesFields draft={draft} axes={axes} onChange={next => change({ axes: next })} />
        <div className={styles.toolbar}>
          <button type="button" className={styles.add} onClick={() => setColumnsOpen(true)}>
            {t("Column settings…")}
          </button>
          <button type="button" className={styles.add} onClick={() => setImportOpen(true)}>
            {t("Import…")}
          </button>
        </div>
        <DataGrid grid={grid} set={set} onColumns={() => setColumnsOpen(true)} />
        {draft.columns.length > 0 && draft.rows.length === 0 && (
          <div className={styles.footer}>
            <button
              type="button"
              className={styles.add}
              disabled={draft.rows.length >= MAX_ROWS}
              onClick={() => change({ draft: addRow(draft) })}
            >
              ＋ {t("Add row")}
            </button>
          </div>
        )}
        {problem && <Problem>{t("Does not fit on the paper")}</Problem>}
      </Form>
      {columnsOpen && (
        <ColumnsModal
          columns={draft.columns}
          onApply={plan => {
            const done = applyColumns(draft, axes, plan)
            if (typeof done === "number") return done
            set(withColumns(grid, done))
            return null
          }}
          onClose={() => setColumnsOpen(false)}
        />
      )}
      {importOpen && (
        <ImportModal
          before={draft}
          strict={false}
          onApply={next => set(withColumns(grid, { draft: next, axes: importedAxes(axes, draft, next) }))}
          onClose={() => setImportOpen(false)}
        />
      )}
      {grid.closing && (
        <Confirm
          message={t("Discard changes and close?")}
          ok={t("Discard")}
          cancel={t("Keep")}
          onOk={onClose}
          onCancel={() => set({ ...grid, closing: false })}
        />
      )}
    </Dialog>
  )
}
