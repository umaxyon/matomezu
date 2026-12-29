// チャートの編集のダイアログ: 題の行に外枠（枠線）の入り切り、上に指すデータセット（名前と［開く］［別のデータセットを選ぶ…］。指していなければ［在る…を選ぶ］［新しいデータセットを作る］）、
// その下にキャプション・本文と文字の置き場所（TextFields）、見た目と軸（AxesFields）。軸の列と選んだ行は、開いたときのデータセットの表から選ぶ。
// 表はダイアログでは書き換えない（データセットのページで書く）。確定は item-update 1 回で、軸は表の列と行の id で書く
import { useId, useState } from "react"
import type { CommandId, MessageKey } from "../../../../plugin-api"
import { NO_ITEM, NO_PAGE, type UnfinishedOn } from "../../../../plugin-api"
import {
  type DialogProps,
  useCommand,
  useCoreCatalog,
  useHoldUnfinished,
  useItem,
  useMessages,
  usePerform,
  useT,
  useUsedPage,
} from "../../../../plugin-api/ui"
import { refusalMessage } from "../../../base"
import { ActionButton, Dialog, Form, OneLineText, Problem, Switch } from "../../../base/ui"
import styles from "../dataset/DataDialog.module.css"
import { type Draft, toDraft } from "../dataset/draft"
import { kit } from "../kit"
import { AxesFields } from "./AxesFields"
import { drawnAxes } from "./axes"
import { type AxesDraft, axesByIds, axesOk, axesProps, toAxesDraft } from "./axes-draft"
import { CHART, type ChartBorder, type ChartProps, type ChartTextDraft } from "./chart"
import { CHART_DATASET_NEW, CHART_DATASET_OPEN, CHART_DATASET_SET } from "./dataset-commands"
import { TextFields } from "./TextFields"

const LIBRARY_PAGE_CHOOSE = "@matomezu/base:library-page-choose" satisfies CommandId

import { NO_TABLE, tableOfPage } from "./table-in"

export function EditChartDialog({ args, onClose }: DialogProps<{ page: string; item: string }>) {
  const placed = useItem(args.page, args.item, CHART.id)
  if (placed === NO_ITEM) return null
  return <Loaded args={args} props={placed.props} onClose={onClose} />
}

function Loaded({
  args,
  props,
  onClose,
}: {
  args: { page: string; item: string }
  props: ChartProps
  onClose: () => void
}) {
  const used = useUsedPage({ id: args.item, x: 0, y: 0, item: CHART.id, props }, props.dataset ?? "")
  const found = used === NO_PAGE ? NO_TABLE : tableOfPage(used)
  const table = found === NO_TABLE ? undefined : found
  // 開いたときの表で、軸の下書きを作る（開いている間に表が変わっても、選んでいる軸を置き直さない）
  const [start] = useState(() => {
    const draft = toDraft(table)
    return { table, draft, axes: toAxesDraft(table ? drawnAxes(props, table) : props, table) }
  })
  const [text, setText] = useState<ChartTextDraft>(() => textDraftOf(props))
  const [axes, setAxes] = useState<AxesDraft>(start.axes)
  const [border, setBorder] = useState<ChartBorder>(props.border)
  const [refused, setRefused] = useState<MessageKey | null>(null) // 断られたわけの文言
  const catalog = useCoreCatalog()
  const perform = usePerform()
  const save = () => {
    const done = perform(
      "@matomezu/paper:item-update",
      { item: args.item, props: { ...text, border, ...axesByIds(axesProps(axes), start.table) } },
      { page: args.page },
    )
    if (done.ok) onClose()
    else setRefused(refusalMessage(catalog, done, kit.message("Does not fit on the paper")))
  }
  return (
    <ChartDialog
      dataset={used === NO_PAGE ? undefined : used.title}
      on={args}
      draft={start.draft}
      text={text}
      axes={axes}
      border={border}
      refused={refused}
      onText={next => {
        setText(next)
        setRefused(null)
      }}
      onBorder={setBorder}
      onAxes={setAxes}
      startBody={props.body ?? ""}
      body={{ on: { page: args.page }, form: `${args.item}:body` }}
      onSubmit={save}
      onClose={onClose}
    />
  )
}

// 文字の領域の項目の下書き
const textDraftOf = (p: ChartTextDraft): ChartTextDraft => ({
  caption: p.caption,
  rule: p.rule,
  body: p.body,
  captionAlign: p.captionAlign,
  bodyAlign: p.bodyAlign,
  textAt: p.textAt,
})

function ChartDialog({
  dataset,
  on,
  draft,
  text,
  axes,
  border,
  refused,
  onText,
  onBorder,
  onAxes,
  startBody,
  body,
  onSubmit,
  onClose,
}: {
  dataset: string | undefined // 指すデータセットの名前（指していないか、読めなければ undefined）
  on: { page: string; item: string }
  draft: Draft
  text: ChartTextDraft
  axes: AxesDraft
  border: ChartBorder
  refused: MessageKey | null // 断られたわけの文言（断られていなければ null）
  onText: (t: ChartTextDraft) => void
  onBorder: (b: ChartBorder) => void
  onAxes: (a: AxesDraft) => void
  startBody: string
  body: { on: UnfinishedOn; form: string } // 本文を書きかけ置き場に預ける所（窓を読み直したあと、同じダイアログを開くと戻る）
  onSubmit: () => void
  onClose: () => void
}) {
  const t = useMessages(kit)
  const anyT = useT()
  const form = useId()
  const open = useCommand(CHART_DATASET_OPEN.id, on)
  // 書庫で選ぶ（選んだデータセットを chart-dataset-set に渡す）
  const chosen = { command: CHART_DATASET_SET.id, args: on }
  const choose = useCommand(LIBRARY_PAGE_CHOOSE, chosen)
  const newOn = { ...on, name: t("Dataset") }
  const made = useCommand(CHART_DATASET_NEW.id, newOn)
  useHoldUnfinished(kit, body, startBody, text.body ?? "", restored => onText({ ...text, body: restored }))
  // 列が無ければ表は無いので、軸は見ない
  const ok = draft.columns.length === 0 || axesOk(axes, draft)
  // ダイアログを閉じてから、コマンドを行う（開く・選ぶは、窓や書庫に移る）
  const then = (run: () => void) => () => {
    onClose()
    run()
  }
  return (
    <Dialog
      title={t("Edit chart")}
      width={560}
      onClose={onClose}
      aside={
        <div className={styles.border}>
          <span>{t("Border")}</span>
          <Switch label={t("Border")} checked={border !== "none"} onChange={on => onBorder(on ? "line" : "none")} />
        </div>
      }
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ok}>
            {t("OK")}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready={ok} onSubmit={onSubmit}>
        <div className={styles.toolbar}>
          <OneLineText className={styles.dataset} text={`${t("Dataset")}: ${dataset ?? t("None")}`} />
          {dataset === undefined ? (
            <>
              <button type="button" className={styles.add} onClick={then(() => choose.run(chosen))}>
                {t("Choose one…")}
              </button>
              <button type="button" className={styles.add} onClick={then(() => made.run(newOn))}>
                {t("New dataset")}
              </button>
            </>
          ) : (
            <>
              <button type="button" className={styles.add} onClick={then(() => open.run(on))}>
                {t("Open")}
              </button>
              <button type="button" className={styles.add} onClick={then(() => choose.run(chosen))}>
                {t("Choose another dataset…")}
              </button>
            </>
          )}
        </div>
        <TextFields text={text} onChange={onText} />
        <AxesFields draft={draft} axes={axes} onChange={onAxes} />
        {refused && <Problem>{anyT(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}
