// 箱の編集のダイアログ（歯車）: テーマと色を選ぶ。文字はブロックをその場で書き、寄せと縦の位置はバーで変える。
// テーマは「ページのテーマ」（箱に当てない）か、ページのタイプが使えるテーマから選ぶ。色は色を選ぶポップアップで、箱の（無ければページの）テーマの代表色か、好きな色を選ぶ。
// 選んだテーマと色は、決める前から箱に重ねて見せる（ダイアログの下書き。確定で書き、キャンセルでは元のまま）。
// 書き換えは、箱の項目を変えるアクション item-update。断られたら閉じずに理由を出す

import { useCallback, useEffect, useId, useState } from "react"
import { type ItemProps, type MessageKey, NO_DIALOG_PREVIEW, NO_ITEM, NO_OUTERMOST } from "../../../plugin-api"
import { type DialogProps, useActions, useCoreCatalog, useItem, useMessages, usePerform } from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import {
  ActionButton,
  ColorPicker,
  controlClass,
  Dialog,
  Field,
  Form,
  NO_COLOR,
  NO_SWATCHES,
  Problem,
  rowClass,
  useOutermostOf,
  usePageTheme,
  usePageThemes,
  useSwatches,
} from "../../base/ui"
import { BOX, BOX_FILL, NEST_BOX } from "./box"
import { kit } from "./kit"

type BoxProps = ItemProps<typeof BOX.id>

// 選んだそばから箱に見せる項目（テーマの undefined はページのテーマ、色の undefined はテーマの塗り）
type Look = Pick<BoxProps, "theme" | "color">

export function EditBoxDialog({ args, onClose }: DialogProps<{ page: string; item: string }>) {
  const t = useMessages(kit)
  const form = useId()
  const catalog = useCoreCatalog()
  const outermost = useOutermostOf()
  const pageTheme = usePageTheme()
  // 編集するのは箱か内包ボックス（項目は同じ）
  const box = useItem(args.page, args.item, BOX.id)
  const nestBox = useItem(args.page, args.item, NEST_BOX.id)
  const start = box !== NO_ITEM ? box.props : nestBox !== NO_ITEM ? nestBox.props : undefined
  const { previewDialog } = useActions()
  const perform = usePerform()
  const themes = usePageThemes() // ページのタイプが使えるテーマ
  // 始めのテーマ（使えないテーマが残っていれば「ページのテーマ」から始める。データのテーマは変えない限り残す）
  const startTheme = themes.some(th => th.id === start?.theme) ? (start?.theme ?? "") : ""
  const [theme, setTheme] = useState(startTheme)
  const [color, setColor] = useState(start?.color)
  const [refused, setRefused] = useState<MessageKey | null>(null) // 断られたわけの文言
  // 色の見本: 箱の（無ければページの）テーマの代表色と塗り
  const swatches = useSwatches(theme || pageTheme, BOX_FILL)
  const changed = theme !== startTheme || color !== start?.color
  const preview = useCallback(
    (look: Look | null) =>
      previewDialog(
        look && outermost !== NO_OUTERMOST ? { outermost, item: args.item, props: look } : NO_DIALOG_PREVIEW,
      ),
    [outermost, args.item, previewDialog],
  )
  useEffect(() => {
    preview(changed ? { theme: theme || undefined, color } : null)
  }, [changed, theme, color, preview])
  if (outermost === NO_OUTERMOST || !start) return null
  const update = () => {
    // 「ページのテーマ」・色の「なし」に戻したら、箱のテーマ・色の項目を消す。テーマは変えたときだけ送る（使えないテーマが残っていても、色は直せる）
    const done = perform(
      "@matomezu/paper:item-update",
      { item: args.item, props: { ...(theme === startTheme ? {} : { theme: theme || null }), color: color ?? null } },
      { page: args.page },
    )
    if (done.ok) onClose()
    setRefused(done.ok ? null : refusalMessage(catalog, done, kit.message("Does not fit on the paper")))
  }
  return (
    <Dialog
      title={t("Edit box")}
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
      <Form id={form} ready onSubmit={update}>
        <Field label={t("Theme")}>
          {id => (
            <select id={id} className={controlClass} value={theme} onChange={e => setTheme(e.target.value)}>
              <option value="">{t("Page's theme")}</option>
              {themes.map(th => (
                <option key={th.id} value={th.id}>
                  {t(th.title)}
                </option>
              ))}
            </select>
          )}
        </Field>
        {swatches !== NO_SWATCHES && (
          <div className={rowClass}>
            <span>{t("Color")}</span>
            <ColorPicker
              label={t("Color")}
              value={color ?? NO_COLOR}
              palette={swatches.palette}
              none={swatches.none}
              onChange={c => setColor(c === NO_COLOR ? undefined : c)}
            />
          </div>
        )}
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}
