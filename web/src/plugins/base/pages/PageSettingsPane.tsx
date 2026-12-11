// 基本設定のダイアログのページのタブ: どのタイプも同じ並びで、名前の列のある行に並べる（タイプが持たない行は出さない）。
// 名前と鍵・紙と向き・可変ページかと増やす向き（PaperControls.tsx）・見た目（テーマと紙の色）・印刷（印刷の項目 print）・そのほかの base の項目・削除のボタン。
// タイプやアイテムのプラグインが定義した項目と、タイプが足すコンポーネント（pageSettingsPanes）は、タイプの設定のダイアログ（TypeSettingsDialog.tsx）に並べる。
// どれも変えたらすぐ書く（名前は Enter か焦点が外れたとき）。名前が空か断られたら、打った文字を残して理由を下に出す。ほかの断りはトーストで知らせる。
// 鍵はすぐ page-lock・page-unlock を行う（認可ステップが止めていれば押せない）。認可ステップが page-update を止めていれば（ロックなど）鍵のほかを押せない。
// ページを削除するボタンは、ページがブックに入っているときだけ出す（ブックの外のページを捨てるのは、書庫の画面）。認可ステップが page-remove を止めていれば押せない。
// 上に重ねたモーダルで確かめてから page-remove を行う（中身ごと消え、戻せないため）。消せたらダイアログを閉じる

import { type ReactNode, useState } from "react"
import { NO_PAGE } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { useCatalog } from "../../../ui/store-context"
import { NO_PERMISSION, useAllowed, useBook, useOutsideBinder, usePageById, usePerform } from "../../../ui/view-hooks"
import { PAGE_PAPER_COLOR, PAGE_THEME } from "../book-look/look"
import { pageSettingDefsIn } from "../book-settings"
import { useSettingControls } from "../book-settings/SettingControls"
import { CommitTextField } from "../dialog-host/CommitTextField"
import { Confirm } from "../dialog-host/Confirm"
import { ActionButton, Fields, Line, rowClass } from "../dialog-host/FormParts"
import { useToastRefused } from "../dialog-host/refusal-hooks"
import { kit } from "../kit"
import { PAGE_LOCK, PAGE_UNLOCK } from "../lock"
import { LockToggle } from "../lock/LockToggle"
import { SettingLinePlace } from "../settings/SettingLine"
import { helpOf } from "../settings/SettingRow"
import { showsPageDelete } from "./opened-lineup"
import { PagePaperFields } from "./PaperControls"
import { PAGE_REMOVE } from "./page-remove"
import { PAGE_UPDATE } from "./page-update"

// 見た目の行に並べる項目（この順）
const LOOK_IDS: readonly string[] = [PAGE_THEME.id, PAGE_PAPER_COLOR.id]

export function PageSettingsPane({ page: id, onClose }: { page: string; onClose(): void }) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const deletes = showsPageDelete(useBook(), useOutsideBinder())
  const found = usePageById(id)
  const perform = usePerform()
  const toastRefused = useToastRefused()
  const update = useAllowed(PAGE_UPDATE.id, { page: id })
  const blocked = !update.ok && update.permission !== NO_PERMISSION
  const removable = useAllowed(PAGE_REMOVE.id, { page: id }).ok
  const lockable = useAllowed(found !== NO_PAGE && found.locked === true ? PAGE_UNLOCK.id : PAGE_LOCK.id, {
    page: id,
  }).ok
  const [confirming, setConfirming] = useState(false)
  const basic = found === NO_PAGE ? [] : pageSettingDefsIn(catalog, found.type, "basic")
  const looks = basic.filter(d => LOOK_IDS.includes(d.id))
  const prints = basic.filter(d => d.print)
  const rest = basic.filter(d => !looks.includes(d) && !prints.includes(d))
  const at = { of: "page", page: found } as const
  const lookControls = useSettingControls(
    at,
    looks.map(d => d.id),
  )
  const printControls = useSettingControls(
    at,
    prints.map(d => d.id),
  )
  const restControls = useSettingControls(
    at,
    rest.map(d => d.id),
  )
  if (found === NO_PAGE) return null
  const page = found
  const locked = page.locked === true
  const lock = (on: boolean) => toastRefused(perform(on ? PAGE_LOCK.id : PAGE_UNLOCK.id, {}, { page: page.id }))
  const rename = (title: string) => perform(PAGE_UPDATE.id, { title }, { page: page.id })
  const remove = () => {
    if (perform(PAGE_REMOVE.id, { page: page.id }).ok) onClose()
    else setConfirming(false)
  }
  // 項目のコンポーネントを 1 行にまとめる（1 つなら項目の名前の行、2 つからは見出し heading の行に、2 つめから小さな名前を添えて）
  const lineOf = (heading: string, controls: ReactNode[]) =>
    controls.length < 2 ? (
      <SettingLinePlace mode="line">{controls}</SettingLinePlace>
    ) : (
      <Line label={heading}>
        {controls.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 並びは項目の定義の順で変わらない
          <SettingLinePlace key={i} mode={i === 0 ? "bare" : "part"}>
            {c}
          </SettingLinePlace>
        ))}
      </Line>
    )
  const printHelp = prints[0] ? helpOf(prints[0], t) : undefined
  return (
    <>
      <Fields
        lead={
          // 名前の行は、押せなくする入れ物の外に置く（鍵は認可ステップが page-update を止めていても押せる。ロックを外すため）
          <CommitTextField
            label={t("Name")}
            value={page.title}
            required
            disabled={blocked}
            line
            after={
              <LockToggle
                locked={locked}
                label={t(locked ? "Unlock page" : "Lock page")}
                onChange={lock}
                disabled={!lockable}
              />
            }
            onCommit={rename}
          />
        }
        disabled={blocked}
      >
        <PagePaperFields page={page} line />
        {lineOf(t("Look"), lookControls)}
        {printControls.length > 0 && (
          <Line label={t("Print rows")} help={printHelp}>
            <SettingLinePlace mode={printControls.length < 2 ? "bare" : "part"}>{printControls}</SettingLinePlace>
          </Line>
        )}
        <SettingLinePlace mode="line">{restControls}</SettingLinePlace>
        {deletes && (
          <div className={rowClass}>
            <ActionButton danger disabled={!removable} onClick={() => setConfirming(true)}>
              {t("Delete page")}
            </ActionButton>
          </div>
        )}
      </Fields>
      {confirming && (
        <Confirm
          message={t("The page and its contents will be deleted")}
          ok={t("Delete")}
          cancel={t("Cancel")}
          onOk={remove}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}
