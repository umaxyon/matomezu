// リストのダイアログ: 追加と編集で同じ並び。キャプション（名前の右に左・中央・右の寄せ）、テーマ・色・行の色分けを横に並べた行、追加ボタン（行を足す「＋」を出すか）のスイッチ、
// チェックリストのスイッチと、入れたときだけ下に開く「チェック済みを」（グレーアウト・並べ替え）、行があるときの「行の高さ」。テーマと色は箱のダイアログと同じ。
// 編集では、選んだ寄せ・テーマ・色・チェックリスト・行の色分け・追加ボタン・チェック済みの見せ方・行の高さを決める前からリストに重ねて見せる（ダイアログの下書き。確定で書き、キャンセルでは元のまま）。
// チェックの入った行があるリストのチェックリストを切ろうとしたら、切る前に上に重ねたモーダルで確かめる（「チェックの状態が消えます」と、消す・戻すのボタン。base の Confirm）。確定すると行のチェックは消える（項目の書き換えで）。
// 編集には「行の高さ」（どれも高さの書き換え。決まりではない）: 「中身が見える高さにそろえる」は行ごとにその行の本文が全部見える高さに（行ごとに違う）、
// 「行にそろえる」は選んだ行数（「最大行」なら本文の一番長い行が全部見える行数）に、本文の量によらず全部の行を同じ高さにする。
// これも下書きで見せ、確定で行の行数を書き換える（row-lines-set）。
// 追加は決めた項目の値を、開いた側が渡した置き方（ShapeAddArgs の place）に渡す（置く・選ぶ・断りの文は開いた側が持つ）。編集はリストの項目を、開いた側が渡した書き方（ShapeEditArgs の update）で書き換える

import { useCallback, useEffect, useId, useState } from "react"
import {
  type ItemProps,
  type MessageKey,
  NO_ITEM,
  NO_OUTERMOST,
  type ShapeAddArgs,
  type ShapeEditArgs,
  WRITTEN,
} from "../../../plugin-api"
import { type DialogProps, useItem, useMessages, usePerform } from "../../../plugin-api/ui"
import {
  ActionButton,
  CaptionField,
  ColorRow,
  Confirm,
  controlClass,
  Dialog,
  dividerClass,
  Form,
  inlineClass,
  Problem,
  pairClass,
  Section,
  SelectButton,
  Switch,
  SwitchPanel,
  ThemeSelect,
  useDialogPreview,
  useOutermostOf,
  usePageTheme,
  useStartTheme,
  useSwatches,
} from "../../base/ui"
import { ROW_LINES } from "./actions"
import { kit } from "./kit"

import { LIST, LIST_FILL, type ListRow } from "./list"
import { withRowLines } from "./rows"
import type { RowsLines } from "./size"

// ダイアログの高さ（全部の入力Formが出たときの高さ。チェックリストなどで入力Formが増えても大きさを変えない）
const DIALOG_HEIGHT = 480
// ダイアログの幅（行の高さの 2 つの操作が 1 行に並ぶ幅）
const DIALOG_WIDTH = 440

// 全部の行をそろえる行数の選択肢（「最大行」のほか）
const PICKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

type ListProps = ItemProps<typeof LIST.id>

// 選んだそばからリストに見せる項目
type Look = Pick<
  ListProps,
  "captionAlign" | "theme" | "color" | "checklist" | "zebra" | "rowStyle" | "addButton" | "checkedGray" | "checkedOrder"
>

const EMPTY: ListProps = {
  caption: "",
  captionAlign: "center",
  checklist: false,
  zebra: false,
  rowStyle: "card",
  addButton: true,
  checkedGray: false,
  checkedOrder: "none",
}

export function AddListDialog({ args, onClose }: DialogProps<ShapeAddArgs>) {
  const outermost = useOutermostOf()
  const pageTheme = usePageTheme()
  const add = (props: ListProps) => {
    const no = args.place(props)
    if (no === WRITTEN) onClose()
    return no === WRITTEN ? null : no
  }
  return (
    <ListDialog
      title={kit.message("Add list")}
      submit={kit.message("Add")}
      start={EMPTY}
      checked={false}
      pageTheme={pageTheme}
      ready={outermost !== NO_OUTERMOST}
      onSubmit={add}
      onClose={onClose}
    />
  )
}

export function EditListDialog({ args, onClose }: DialogProps<ShapeEditArgs>) {
  const outermost = useOutermostOf()
  const pageTheme = usePageTheme()
  const item = useItem(args.page, args.item, LIST.id)
  const found = item === NO_ITEM ? undefined : item
  const show = useDialogPreview<Look>(args.item)
  const perform = usePerform()
  // 行の高さの下書き（rowLines）は、行の行数を書き換えた行の並びとして見せる（項目の下書きを当てたリストで数える）
  const preview = useCallback(
    (look: Look | null, rowLines?: RowsLines) => {
      if (!look || !found) return show(null)
      show(
        look,
        rowLines === undefined
          ? undefined
          : { children: withRowLines({ ...found, props: { ...found.props, ...look } }, rowLines).children },
      )
    },
    [found, show],
  )
  if (outermost === NO_OUTERMOST || !found) return null
  const rows: readonly ListRow[] = found.children ?? []
  const update = (props: ListProps, rowLines?: RowsLines) => {
    // 「ページのテーマ」・色の「なし」に戻したら、リストのテーマ・色の項目を消す
    const refused = args.update({
      ...props,
      // テーマは変えたときだけ送る（使えないテーマが残っていても、ほかの項目は直せる）
      ...(props.theme === found.props.theme ? {} : { theme: props.theme ?? null }),
      color: props.color ?? null,
    })
    if (refused === WRITTEN && rowLines !== undefined && rows.length > 0)
      perform(ROW_LINES.id, { list: args.item, lines: rowLines }, { page: args.page })
    if (refused === WRITTEN) onClose()
    return refused === WRITTEN ? null : refused
  }
  return (
    <ListDialog
      title={kit.message("Edit list")}
      submit={kit.message("OK")}
      start={found.props}
      checked={rows.some(r => r.props.checked === true)}
      hasRows={rows.length > 0}
      pageTheme={pageTheme}
      ready
      onSubmit={update}
      onPreview={preview}
      onClose={onClose}
    />
  )
}

function ListDialog({
  title,
  submit,
  start,
  checked,
  hasRows = false,
  pageTheme,
  ready,
  onSubmit,
  onPreview,
  onClose,
}: {
  title: MessageKey
  submit: MessageKey
  start: ListProps
  checked: boolean // チェックの入った行があるか（チェックリストを切るときに確かめる）
  hasRows?: boolean // 行があるか（あれば「行の高さ」を出す）
  pageTheme: string
  ready: boolean
  onSubmit: (props: ListProps, rowLines?: RowsLines) => MessageKey | null // 断られたわけの文言（決められたら null）
  onPreview?: (look: Look | null, rowLines?: RowsLines) => void // テーマ・色・チェックリスト・行の色分け・行の高さを選んだ（元の値に戻せば null）
  onClose: () => void
}) {
  const t = useMessages(kit)
  const form = useId()
  const [head, setHead] = useState({ caption: start.caption, captionAlign: start.captionAlign }) // キャプションと寄せ
  const { caption, captionAlign } = head
  const startTheme = useStartTheme(start.theme)
  const [theme, setTheme] = useState(startTheme)
  const [color, setColor] = useState(start.color)
  const [checklist, setChecklist] = useState(start.checklist)
  const [zebra, setZebra] = useState(start.zebra)
  const [rowStyle, setRowStyle] = useState(start.rowStyle)
  const [addButton, setAddButton] = useState(start.addButton)
  const [checkedGray, setCheckedGray] = useState(start.checkedGray)
  const [checkedOrder, setCheckedOrder] = useState(start.checkedOrder)
  const [confirming, setConfirming] = useState(false)
  const [refused, setRefused] = useState<MessageKey | null>(null) // 断られたわけの文言
  const [rowLines, setRowLines] = useState<RowsLines | undefined>(undefined)
  const [pick, setPick] = useState<number | "max">("max")
  const swatches = useSwatches(theme || pageTheme, LIST_FILL)
  const changed =
    captionAlign !== start.captionAlign ||
    theme !== startTheme ||
    color !== start.color ||
    checklist !== start.checklist ||
    zebra !== start.zebra ||
    rowStyle !== start.rowStyle ||
    addButton !== start.addButton ||
    checkedGray !== start.checkedGray ||
    checkedOrder !== start.checkedOrder ||
    rowLines !== undefined
  useEffect(() => {
    onPreview?.(
      changed
        ? {
            captionAlign,
            theme: theme || undefined,
            color,
            checklist,
            zebra,
            rowStyle,
            addButton,
            checkedGray,
            checkedOrder,
          }
        : null,
      rowLines,
    )
  }, [
    changed,
    captionAlign,
    theme,
    color,
    checklist,
    zebra,
    rowStyle,
    addButton,
    checkedGray,
    checkedOrder,
    rowLines,
    onPreview,
  ])
  const toggleChecklist = (on: boolean) => {
    // チェックの入った行があるリストで切るなら、切る前に確かめる（確かめている間は入ったまま）
    if (!on && start.checklist && checked) setConfirming(true)
    else setChecklist(on)
  }
  return (
    <Dialog
      title={t(title)}
      height={DIALOG_HEIGHT}
      width={DIALOG_WIDTH}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready || confirming}>
            {t(submit)}
          </ActionButton>
        </>
      }
    >
      <Form
        id={form}
        ready={ready && !confirming}
        onSubmit={() => {
          const no = onSubmit(
            {
              caption,
              captionAlign,
              checklist,
              zebra,
              rowStyle,
              addButton,
              checkedGray,
              checkedOrder,
              ...(theme === startTheme ? (start.theme ? { theme: start.theme } : {}) : theme ? { theme } : {}),
              ...(color ? { color } : {}),
            },
            rowLines,
          )
          setRefused(no)
        }}
      >
        <CaptionField text={head} onChange={setHead} />
        <div className={inlineClass}>
          <label className={pairClass}>
            <span>{t("Theme")}</span>
            <ThemeSelect value={theme} onChange={setTheme} />
          </label>
          <ColorRow
            swatches={swatches}
            value={color}
            onPick={setColor}
            onClear={() => setColor(undefined)}
            className={pairClass}
          />
          <span className={dividerClass} aria-hidden="true" />
          <span className={pairClass}>
            <span>{t("Alternating row colors")}</span>
            <Switch label={t("Alternating row colors")} checked={zebra} onChange={setZebra} />
          </span>
        </div>
        <div className={inlineClass}>
          <label className={pairClass}>
            <span>{t("Row style")}</span>
            <select
              className={controlClass}
              value={rowStyle}
              onChange={e => setRowStyle(e.target.value as ListProps["rowStyle"])}
            >
              <option value="card">{t("Cards")}</option>
              <option value="rules">{t("Rules")}</option>
            </select>
          </label>
          <span className={dividerClass} aria-hidden="true" />
          <span className={pairClass}>
            <span>{t("Add button")}</span>
            <Switch label={t("Add button")} checked={addButton} onChange={setAddButton} />
          </span>
        </div>
        <SwitchPanel label={t("Checklist")} title={t("Checked rows")} checked={checklist} onChange={toggleChecklist}>
          <div className={inlineClass}>
            <span className={pairClass}>
              <span>{t("Gray out")}</span>
              <Switch label={t("Gray out")} checked={checkedGray} onChange={setCheckedGray} />
            </span>
            <span className={dividerClass} aria-hidden="true" />
            <label className={pairClass}>
              <span>{t("Reorder")}</span>
              <select
                className={controlClass}
                value={checkedOrder}
                onChange={e => setCheckedOrder(e.target.value as ListProps["checkedOrder"])}
              >
                <option value="none">{t("Not reordered")}</option>
                <option value="first">{t("First")}</option>
                <option value="last">{t("Last")}</option>
              </select>
            </label>
          </div>
        </SwitchPanel>
        {confirming && (
          <Confirm
            message={t("Check marks will be removed")}
            ok={t("Remove")}
            cancel={t("Keep")}
            onOk={() => {
              setConfirming(false)
              setChecklist(false)
            }}
            onCancel={() => setConfirming(false)}
          />
        )}
        {hasRows && (
          <Section title={t("Row height")}>
            <div className={inlineClass}>
              <SelectButton
                label={t("Lines")}
                value={String(pick)}
                options={[
                  { value: "max", label: t("Most lines") },
                  ...PICKS.map(n => ({ value: String(n), label: String(n) })),
                ]}
                buttons={[{ label: t("Align"), onClick: () => setRowLines(pick) }]}
                onChange={v => setPick(v === "max" ? "max" : Number(v))}
              />
              <span className={dividerClass} aria-hidden="true" />
              <ActionButton onClick={() => setRowLines("fit")}>{t("Fit each row to its body")}</ActionButton>
            </div>
          </Section>
        )}
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}
