// バインダの設定のダイアログ（スライドのバインダなど）: 名前と、中のページ全部の紙と向き。題はバインダのページのタイプの名前から作る（「スライドの設定」）。
// 変えたらすぐ、変えた項目だけをアクション binder-update に渡す（紙と向きは中のページ全部に 1 回で付く。名前は Enter か焦点が外れたとき）。見出しの行には閉じるボタンだけを置く。
// 名前が空か断られたら、打った文字を残して理由を下に出す。紙と向きは、書けない物を書かずに確かめて押せなくし、それでも断られたらトーストで知らせる。
// 空のバインダ（ページ 0 枚）は、紙をそろえる相手が無いので、紙と向きを押せない（タイプの既定を出す）。
// ブックの外のバインダ（そのバインダを開いたステージ）では、名前は書庫のアクション entry-rename で、紙と向きは binder-update で変え、削除は出さない（消すのは書庫で）。
// 下の赤い削除のボタンは、上に重ねたモーダルで確かめてから binder-remove を行う（中のページごと消える）。認可ステップが止めていれば押せない

import { useState } from "react"
import { findBinder, NO_BINDER, pagesIn } from "../../../core/book"
import { pageType } from "../../../core/core-catalog"
import { ORIENTATIONS } from "../../../core/def/paper"
import { NO_BOOK } from "../../../store/commands/def"
import { useMessages } from "../../../ui/i18n"
import { type DialogProps, NO_REFUSAL } from "../../../ui/plugin"
import { useCatalog } from "../../../ui/store-context"
import { useActions, useAllowedOn, useBook, useOutsideBinder, usePerform, useTryPerform } from "../../../ui/view-hooks"
import { CommitTextField } from "../dialog-host/CommitTextField"
import { Confirm } from "../dialog-host/Confirm"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton, Fields, rowClass } from "../dialog-host/FormParts"
import { useRefusalMessage } from "../dialog-host/useRefusalMessage"
import { kit } from "../kit"
import { ENTRY_RENAME } from "../library/entry-move"
import { useIrreversibleNote } from "../library/useIrreversibleNote"
import { BINDER_REMOVE, BINDER_UPDATE } from "./binders"
import type { BinderSettingsArgs } from "./commands"
import { type BinderSettingsPatch, binderSettingsSteps, NO_LINEUP, openedLineup } from "./opened-lineup"
import { PaperFields } from "./PaperFields"

export function BinderSettingsDialog({ args, onClose }: DialogProps<BinderSettingsArgs>) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const book = useBook()
  const outside = useOutsideBinder()
  const lineup = openedLineup(book, outside)
  const binder = lineup !== NO_LINEUP ? findBinder(lineup, args.binder) : NO_BINDER
  const type = binder !== NO_BINDER ? catalog.pageTypes.get(binder.pageType) : undefined
  const first = lineup !== NO_LINEUP && binder !== NO_BINDER ? pagesIn(lineup, binder.id)[0] : undefined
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
  const tryPerform = useTryPerform()
  const refusal = useRefusalMessage()
  const { showToast } = useActions()
  if (lineup === NO_LINEUP || binder === NO_BINDER || !type) return null
  const papers = pageType(catalog, binder.pageType).paper.allowed
  // 変えた項目 patch を書き、断られたら理由の文言を返す
  const write = (patch: BinderSettingsPatch) => {
    for (const s of binderSettingsSteps(binder.id, patch, book === NO_BOOK)) {
      const done = (perform as (id: string, args: unknown) => Parameters<typeof refusal>[0] & { ok: boolean })(
        s.action,
        s.args,
      )
      if (!done.ok) return refusal(done)
    }
    return NO_REFUSAL
  }
  const writeOrToast = (patch: BinderSettingsPatch) => {
    const why = write(patch)
    if (why !== NO_REFUSAL) showToast({ kind: "warn", message: why })
  }
  // 紙か向きを変えたら書けないか（確かめられない・認可ステップが止めたときは、押せなくしない）
  const refused = (patch: BinderSettingsPatch) => {
    const done = tryPerform(BINDER_UPDATE.id, { binder: binder.id, ...patch })
    return done.ok || done.reason !== "refused" ? NO_REFUSAL : t(refusal(done))
  }
  const remove = () => {
    if (perform(BINDER_REMOVE.id, { binder: binder.id }).ok) onClose()
    else setConfirming(false)
  }
  return (
    <Dialog
      title={t("{type} settings", { type: t(type.title) })}
      onClose={onClose}
      actions={<ActionButton onClick={onClose}>{t("Close")}</ActionButton>}
    >
      <Fields disabled={!updatable}>
        <CommitTextField
          label={t("Name")}
          value={binder.title}
          disabled={!renamable}
          onCommit={title => {
            if (title.trim() === "") return t("Enter a name")
            const why = write({ title })
            return why === NO_REFUSAL ? why : t(why)
          }}
        />
        <PaperFields
          papers={papers}
          orientations={ORIENTATIONS}
          paper={first?.paper ?? type.paper.default}
          orientation={first?.orientation ?? type.paper.orientation ?? "portrait"}
          locked={!first}
          refusedPaper={paper => refused({ paper })}
          refusedOrientation={orientation => refused({ orientation })}
          onPaper={paper => writeOrToast({ paper })}
          onOrientation={orientation => writeOrToast({ orientation })}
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
      </Fields>
    </Dialog>
  )
}
