// 線の編集のダイアログ: キャプション、通り方（折れ線・直線。自分に戻る線では出さない）と線の種類（実線・破線）、始点と終点の形、
// 端の位置の一回きりの操作（整列・接辺の自動選択・折れ線を自動に戻す・キャプションの位置を自動に戻す。押すと印が付き、確定で行う）、線を消すボタン。
// 通り方・線の種類・端の形は、選んだそばから線に重ねて見せる（ダイアログの下書き。確定で書き、キャンセルでは元のまま）。
// 確定でアクション line-update（変えた項目だけ）。整列は、ほかの項目を変えたあとの形で両端の位置を決める（line/drawn.ts の alignedEndsOf）。
// キャプションで間隔が広がって押した形が紙に収まらなければ、閉じずに理由を出す

import { useCallback, useEffect, useId, useState } from "react"
import { findShape, type MessageKey, NO_DIALOG_PREVIEW, NO_ITEM, NO_OUTERMOST, NO_PAGE } from "../../../plugin-api"
import {
  type DialogProps,
  useActions,
  useCoreCatalog,
  useItem,
  useMessages,
  usePageById,
  usePerform,
} from "../../../plugin-api/ui"
import { portAreasOf, refusalMessage } from "../../base"
import {
  ActionButton,
  Choices,
  controlClass,
  Dialog,
  Field,
  Form,
  inlineClass,
  Problem,
  pairClass,
  rowClass,
  Section,
  TextField,
  useOutermostOf,
} from "../../base/ui"
import { LINE_UPDATE } from "./actions"
import { alignedEndsOf } from "./drawn"
import { type LineOnce, linePatch } from "./edit"
import { HEADS, type Head } from "./heads"
import { DASH_ICONS, ROUTE_ICONS } from "./icons"
import { kit } from "./kit"
import { captionWordsOf, elbowAt, LINE, type LineRoute } from "./line"
import { linesOf, type PlacedLine } from "./placed"

type LineProps = PlacedLine["props"]
type Dash = "solid" | "dashed"
// ダイアログの幅（始点と終点の形のセレクト 2 つが 1 行に並ぶ幅）
const DIALOG_WIDTH = 440
// 選んだそばから線に見せる項目
type Look = Pick<LineProps, "route" | "dash" | "startHead" | "endHead">
// 一回きりの操作
type Once = LineOnce

// 端の形の名前（セレクトForm。"" は無し。記号は形の見当）
const HEAD_LABELS: Record<Head, MessageKey> = {
  arrow: kit.message("▶ Filled triangle"),
  open: kit.message("> Open arrowhead"),
  hollow: kit.message("▷ Hollow triangle"),
  diamond: kit.message("◆ Filled diamond"),
  hollowDiamond: kit.message("◇ Hollow diamond"),
  one: kit.message("ER: one"),
  many: kit.message("ER: many"),
  zeroOne: kit.message("ER: zero or one"),
  zeroMany: kit.message("ER: zero or more"),
  oneMany: kit.message("ER: one or more"),
}

export function EditLineDialog({ args, onClose }: DialogProps<{ page: string; item: string }>) {
  const t = useMessages(kit)
  const form = useId()
  const catalog = useCoreCatalog()
  const outermost = useOutermostOf()
  const found = usePageById(args.page)
  const page = found === NO_PAGE ? undefined : found
  const item = useItem(args.page, args.item, LINE.id)
  const line = item === NO_ITEM ? undefined : item
  const { previewDialog } = useActions()
  const perform = usePerform()
  const elbow = page ? elbowAt(catalog, page) : true
  const startRoute: LineRoute = line?.props.route ?? (elbow ? "elbow" : "straight")
  const [caption, setCaption] = useState(line?.props.caption ?? "")
  const [route, setRoute] = useState<LineRoute>(startRoute)
  const [dash, setDash] = useState<Dash>(line?.props.dash ?? "solid")
  const [startHead, setStartHead] = useState<Head | "">(line?.props.startHead ?? "")
  const [endHead, setEndHead] = useState<Head | "">(line?.props.endHead ?? "")
  const [once, setOnce] = useState<ReadonlySet<Once>>(new Set())
  const [refused, setRefused] = useState<MessageKey | null>(null) // 断られたわけの文言
  const changed =
    route !== startRoute ||
    dash !== (line?.props.dash ?? "solid") ||
    startHead !== (line?.props.startHead ?? "") ||
    endHead !== (line?.props.endHead ?? "")
  const preview = useCallback(
    (look: Look | null) =>
      previewDialog(
        look && outermost !== NO_OUTERMOST ? { outermost, item: args.item, props: look } : NO_DIALOG_PREVIEW,
      ),
    [outermost, args.item, previewDialog],
  )
  useEffect(() => {
    preview(
      changed
        ? {
            route,
            dash: dash === "dashed" ? "dashed" : undefined,
            startHead: startHead || undefined,
            endHead: endHead || undefined,
          }
        : null,
    )
  }, [changed, route, dash, startHead, endHead, preview])
  if (outermost === NO_OUTERMOST || !page || !line) return null
  const self = line.from === line.to
  // キャプションの候補: ページのタイプが、始点のアイテムに決めたもの
  const from = findShape(page, line.from)
  const words = !self && from !== NO_ITEM ? captionWordsOf(catalog, page, from.shape.item) : []
  const rects = portAreasOf(catalog, page)
  const p = line.props
  const fixed = p.exitAt !== undefined || p.enterAt !== undefined
  const captionMoved = !!p.caption?.trim() && (p.captionAt !== undefined || p.captionOffset !== undefined)
  const aligned = alignedEndsOf(line, rects, elbow, linesOf(page)) === null
  // 押した印を入り切りする（整列と接辺の自動選択は、どちらか 1 つ）
  const toggle = (k: Once) =>
    setOnce(now => {
      const next = new Set(now)
      if (next.has(k)) next.delete(k)
      else {
        next.add(k)
        if (k === "align") next.delete("free")
        if (k === "free") next.delete("align")
      }
      return next
    })
  const submit = () => {
    const patch = linePatch(line, { caption, route, dash, startHead, endHead, once }, rects, elbow, linesOf(page))
    if (Object.keys(patch).length === 0) return onClose()
    const done = perform(LINE_UPDATE.id, { line: line.id, props: patch }, { page: page.id })
    if (done.ok) onClose()
    else setRefused(refusalMessage(catalog, done, kit.message("Does not fit on the paper")))
  }
  const remove = () => {
    perform("@matomezu/paper:item-remove", { items: [line.id] }, { page: page.id })
    onClose()
  }
  const heads = [{ value: "" as const, label: t("None") }, ...HEADS.map(h => ({ value: h, label: t(HEAD_LABELS[h]) }))]
  const onceButton = (k: Once, label: MessageKey, help: MessageKey, disabled = false) => (
    <ActionButton pressed={once.has(k)} disabled={disabled} onClick={() => toggle(k)}>
      <span title={t(help)}>{t(label)}</span>
    </ActionButton>
  )
  return (
    <Dialog
      title={t("Edit line")}
      width={DIALOG_WIDTH}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary>
            {t("OK")}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready onSubmit={submit}>
        <Field label={t("Caption")}>
          {id => (
            <TextField
              id={id}
              className={controlClass}
              value={caption}
              placeholder={t("None")}
              onChange={e => setCaption(e.target.value)}
            />
          )}
        </Field>
        {words.length > 0 && (
          <div className={inlineClass}>
            <span className={pairClass}>
              <span>{t("Suggestions")}</span>
              {words.map(w => (
                <ActionButton key={w} onClick={() => setCaption(t(w))}>
                  {t(w)}
                </ActionButton>
              ))}
            </span>
          </div>
        )}
        <div className={inlineClass}>
          {!self && (
            <span className={pairClass}>
              <span>{t("Route")}</span>
              <Choices
                label={t("Route")}
                value={route}
                options={[
                  { value: "elbow", label: t("Elbow"), icon: ROUTE_ICONS.elbow },
                  { value: "straight", label: t("Straight"), icon: ROUTE_ICONS.straight },
                ]}
                onChange={setRoute}
              />
            </span>
          )}
          <span className={pairClass}>
            <span>{t("Line style")}</span>
            <Choices
              label={t("Line style")}
              value={dash}
              options={[
                { value: "solid", label: t("Solid"), icon: DASH_ICONS.solid },
                { value: "dashed", label: t("Dashed"), icon: DASH_ICONS.dashed },
              ]}
              onChange={setDash}
            />
          </span>
        </div>
        <div className={inlineClass}>
          <label className={pairClass}>
            <span>{t("Start")}</span>
            <select
              className={controlClass}
              aria-label={t("Start head")}
              value={startHead}
              onChange={e => setStartHead(e.target.value as Head | "")}
            >
              {heads.map(h => (
                <option key={h.value} value={h.value}>
                  {h.label}
                </option>
              ))}
            </select>
          </label>
          <label className={pairClass}>
            <span>{t("End")}</span>
            <select
              className={controlClass}
              aria-label={t("End head")}
              value={endHead}
              onChange={e => setEndHead(e.target.value as Head | "")}
            >
              {heads.map(h => (
                <option key={h.value} value={h.value}>
                  {h.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {(!self || p.via !== undefined || captionMoved) && (
          <Section title={t("Ends")}>
            <div className={inlineClass}>
              {!self &&
                onceButton(
                  "align",
                  kit.message("Align ends"),
                  kit.message(
                    "Keeps the shape and fixes both ends at the middle of their sides, or straight across where the facing sides overlap",
                  ),
                  aligned,
                )}
              {!self &&
                onceButton(
                  "free",
                  kit.message("Free ends"),
                  kit.message("Stops fixing the ends: the sides and places are chosen from the items' positions"),
                  !fixed,
                )}
              {p.via !== undefined &&
                onceButton(
                  "via",
                  kit.message("Auto bends"),
                  kit.message("Drops the moved middle segments and draws the bends automatically"),
                )}
              {captionMoved &&
                onceButton(
                  "caption",
                  kit.message("Auto caption place"),
                  kit.message("Puts the caption back at its automatic place on the line"),
                )}
            </div>
          </Section>
        )}
        <div className={rowClass}>
          <ActionButton danger onClick={remove}>
            {t("Delete line")}
          </ActionButton>
        </div>
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}
