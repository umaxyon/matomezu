// バインダの設定のダイアログ（スライドのバインダなど）: 名前と、中のページ全部の紙と向き。題はバインダのページのタイプの名前から作る（「スライドの設定」）。
// 見出しの行の右にキャンセルと確定のボタン。名前が空の間は確定できない。確定で、変えた項目だけをアクション binder-update に渡す（紙と向きは中のページ全部に 1 回で付く）。断られたらダイアログを開いたままにする。
// 空のバインダ（ページ 0 枚）は、紙をそろえる相手が無いので、紙と向きを押せない（タイプの既定を出す）。
// ブックの外のバインダ（そのバインダを開いたステージ）では、名前は書庫のアクション entry-rename で、紙と向きは binder-update で変え、削除は出さない（消すのは書庫で）。
// 左下の赤い削除のボタンは、上に重ねたモーダルで確かめてから binder-remove を行う（中のページごと消える）。認可ステップが止めていれば押せない

import { useId, useState } from "react"
import { findBinder, NO_BINDER, pagesIn } from "../../../core/book"
import { pageType } from "../../../core/core-catalog"
import { ORIENTATIONS, type Orientation } from "../../../core/def/paper"
import { NO_BOOK } from "../../../store/commands/def"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useCatalog } from "../../../ui/store-context"
import { useAllowedOn, useBook, useOutsideBinder, usePerform } from "../../../ui/view-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton, controlClass, Field, Form, rowClass } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { ENTRY_RENAME } from "../library/entry-move"
import { useIrreversibleNote } from "../library/useIrreversibleNote"
import { BINDER_REMOVE, BINDER_UPDATE } from "../pages/binders"
import { TextField } from "../text/TextField"
import type { BinderSettingsArgs } from "./commands"
import { binderSettingsSteps, NO_LINEUP, openedLineup } from "./opened-lineup"
import { PaperFields } from "./PaperFields"

export function BinderSettingsDialog({ args, onClose }: DialogProps<BinderSettingsArgs>) {
  const t = useMessages(kit)
  const form = useId()
  const catalog = useCatalog().core
  const book = useBook()
  const outside = useOutsideBinder()
  const lineup = openedLineup(book, outside)
  const binder = lineup !== NO_LINEUP ? findBinder(lineup, args.binder) : NO_BINDER
  const type = binder !== NO_BINDER ? catalog.pageTypes.get(binder.pageType) : undefined
  const first = lineup !== NO_LINEUP && binder !== NO_BINDER ? pagesIn(lineup, binder.id)[0] : undefined
  const [title, setTitle] = useState(binder !== NO_BINDER ? binder.title : "")
  const [paper, setPaper] = useState(first?.paper ?? type?.paper.default ?? "")
  const [orientation, setOrientation] = useState<Orientation>(
    first?.orientation ?? type?.paper.orientation ?? "portrait",
  )
  const on = lineup !== NO_LINEUP ? { book: lineup.id } : undefined
  const updatable = useAllowedOn(BINDER_UPDATE.id, { binder: args.binder }, on).ok
  // ブックの外のバインダの名前は、書庫の entry-rename で変える
  const renamable =
    useAllowedOn(ENTRY_RENAME.id, { entry: args.binder, title: binder !== NO_BINDER ? binder.title : "" }).ok ||
    book !== NO_BOOK
  const removable = useAllowedOn(BINDER_REMOVE.id, { binder: args.binder }, on).ok
  const [confirming, setConfirming] = useState(false)
  const irreversible = useIrreversibleNote(args.binder)
  const perform = usePerform()
  if (lineup === NO_LINEUP || binder === NO_BINDER || !type) return null
  const papers = pageType(catalog, binder.pageType).paper.allowed
  // 変えた項目（紙と向きは、中にページがあるときだけ）
  const patch = {
    ...(title !== binder.title ? { title } : {}),
    ...(first && paper !== first.paper ? { paper } : {}),
    ...(first && orientation !== first.orientation ? { orientation } : {}),
  }
  const ready = title.trim() !== ""
  const submit = () => {
    const steps = binderSettingsSteps(binder.id, patch, book === NO_BOOK)
    if (steps.every(s => (perform as (id: string, args: unknown) => { ok: boolean })(s.action, s.args).ok)) onClose()
  }
  const remove = () => {
    if (perform(BINDER_REMOVE.id, { binder: binder.id }).ok) onClose()
    else setConfirming(false)
  }
  return (
    <Dialog
      title={t("{type} settings", { type: t(type.title) })}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready}>
            {t("OK")}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready={ready} disabled={!updatable} onSubmit={submit}>
        <Field label={t("Name")}>
          {fid => (
            <TextField
              id={fid}
              className={controlClass}
              value={title}
              disabled={!renamable}
              onChange={e => setTitle(e.target.value)}
            />
          )}
        </Field>
        <PaperFields
          papers={papers}
          orientations={ORIENTATIONS}
          paper={paper}
          orientation={orientation}
          locked={!first}
          onPaper={setPaper}
          onOrientation={setOrientation}
        />
        {book !== NO_BOOK && (
          <div className={rowClass}>
            <ActionButton danger disabled={!removable} onClick={() => setConfirming(true)}>
              {t("Delete")}
            </ActionButton>
          </div>
        )}
        {confirming && (
          <Confirm
            message={t("The {type} and its pages will be deleted", { type: t(type.title) })}
            detail={irreversible ? [irreversible] : undefined}
            ok={t("Delete")}
            cancel={t("Cancel")}
            onOk={remove}
            onCancel={() => setConfirming(false)}
          />
        )}
      </Form>
    </Dialog>
  )
}
