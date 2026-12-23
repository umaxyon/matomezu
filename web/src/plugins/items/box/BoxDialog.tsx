// 箱の編集のダイアログ（歯車）: テーマと色、内包ボックスは塗りと枠線の太さも選ぶ。文字はブロックをその場で書き、寄せと縦の位置はバーで変える。
// テーマは「ページのテーマ」（箱に当てない）か、ページのタイプが使えるテーマから選ぶ。色は色を選ぶポップアップで、箱の（無ければページの）テーマの代表色か、好きな色を選ぶ。
// 選んだテーマと色は、決める前から箱に重ねて見せる（ダイアログの下書き。確定で書き、キャンセルでは元のまま）。
// 書き換えは、開いた側が渡した書き方（ShapeEditArgs の update）。断られたら閉じずに理由を出す

import { useEffect, useId, useState } from "react"
import {
  type ItemProps,
  type MessageKey,
  NO_ITEM,
  NO_OUTERMOST,
  type ShapeEditArgs,
  WRITTEN,
} from "../../../plugin-api"
import { type DialogProps, useCoreCatalog, useItem, useMessages, useSettings } from "../../../plugin-api/ui"
import { NO_SERVICE_ICON, serviceIconOf } from "../../base"
import {
  ActionButton,
  Choices,
  ChoiceText,
  ColorRow,
  Dialog,
  Field,
  Form,
  Problem,
  pairClass,
  rowClass,
  ServiceIconPicker,
  ServiceIconView,
  ThemeSelect,
  useDialogPreview,
  useOutermostOf,
  usePageDark,
  usePageTheme,
  useStartTheme,
  useSwatches,
} from "../../base/ui"
import { BOX, BOX_FILL, BOX_TEXT, NEST_BOX, OUTLINE_WIDTHS } from "./box"
import { kit } from "./kit"
import { BOX_ICON_SIDE } from "./size"

type BoxProps = ItemProps<typeof NEST_BOX.id>

// 選んだそばから箱に見せる項目（テーマの undefined はページのテーマ、色の undefined はテーマの塗り）
type Look = Pick<BoxProps, "theme" | "color" | "fillMode" | "outlineWidth" | "textPadding" | "icon">

export function EditBoxDialog({ args, onClose }: DialogProps<ShapeEditArgs>) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const number = new Intl.NumberFormat(lang)
  const form = useId()
  const outermost = useOutermostOf()
  const pageTheme = usePageTheme()
  // 編集するのは箱か内包ボックス
  const box = useItem(args.page, args.item, BOX.id)
  const nestBox = useItem(args.page, args.item, NEST_BOX.id)
  const start = box !== NO_ITEM ? box.props : nestBox !== NO_ITEM ? nestBox.props : undefined
  const nest = nestBox === NO_ITEM ? undefined : nestBox.props
  const catalog = useCoreCatalog()
  const [icon, setIcon] = useState(nest?.icon)
  const [picking, setPicking] = useState(false)
  const dark = usePageDark()
  const picture = icon ? serviceIconOf(catalog, icon) : NO_SERVICE_ICON
  const background =
    picture === NO_SERVICE_ICON ? undefined : dark ? (picture.darkBackground ?? picture.background) : picture.background
  const startPadding = nest?.textPadding ?? "standard"
  const [textPadding, setTextPadding] = useState(startPadding)
  const startMode = nest?.fillMode ?? "filled"
  const startWidth = nest?.outlineWidth ?? 1
  const [fillMode, setFillMode] = useState(startMode)
  const [outlineWidth, setOutlineWidth] = useState(startWidth)
  const startTheme = useStartTheme(start?.theme)
  const [theme, setTheme] = useState(startTheme)
  const [color, setColor] = useState(start?.color)
  const [refused, setRefused] = useState<MessageKey | null>(null) // 断られたわけの文言
  // 色の見本: 箱の（無ければページの）テーマの代表色と塗り
  const outline = fillMode === "outline"
  const swatches = useSwatches(theme || pageTheme, outline ? BOX_TEXT : BOX_FILL)
  const changed =
    icon !== nest?.icon ||
    textPadding !== startPadding ||
    theme !== startTheme ||
    color !== start?.color ||
    fillMode !== startMode ||
    outlineWidth !== startWidth
  const preview = useDialogPreview<Look>(args.item)
  useEffect(() => {
    preview(
      changed ? { theme: theme || undefined, color, ...(nest && { fillMode, outlineWidth, textPadding, icon }) } : null,
    )
  }, [changed, theme, color, nest, fillMode, outlineWidth, textPadding, icon, preview])
  if (outermost === NO_OUTERMOST || !start) return null
  if (picking) {
    const back = () => setPicking(false)
    return (
      <Dialog
        title={t("Service icon")}
        width={520}
        onClose={back}
        actions={<ActionButton onClick={back}>{t("Cancel")}</ActionButton>}
      >
        <ServiceIconPicker
          value={icon ?? NO_SERVICE_ICON}
          onPick={choice => {
            setIcon(choice.id)
            back()
          }}
        />
      </Dialog>
    )
  }
  const update = () => {
    // 「ページのテーマ」・色の「なし」に戻したら、箱のテーマ・色の項目を消す。テーマは変えたときだけ送る（使えないテーマが残っていても、色は直せる）
    const refused = args.update({
      ...(theme === startTheme ? {} : { theme: theme || null }),
      color: color ?? null,
      ...(nest && icon !== nest.icon && { icon: icon ?? null }),
      ...(nest && textPadding !== startPadding && { textPadding: textPadding === "standard" ? null : textPadding }),
      ...(nest && fillMode !== startMode && { fillMode: outline ? fillMode : null }),
      ...(nest && outlineWidth !== startWidth && { outlineWidth: outlineWidth === 1 ? null : outlineWidth }),
    })
    if (refused === WRITTEN) onClose()
    else setRefused(refused)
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
        <Field label={t("Theme")}>{id => <ThemeSelect id={id} value={theme} onChange={setTheme} />}</Field>
        {nest && (
          <div className={pairClass}>
            <span>{t("Fill")}</span>
            <Choices
              label={t("Fill")}
              value={fillMode}
              options={[
                { value: "filled", label: t("Filled"), icon: <ChoiceText>{t("Filled")}</ChoiceText> },
                { value: "outline", label: t("Outline only"), icon: <ChoiceText>{t("Outline only")}</ChoiceText> },
              ]}
              onChange={setFillMode}
            />
          </div>
        )}
        {nest && outline && (
          <div className={pairClass}>
            <span>{t("Thickness")}</span>
            <Choices
              label={t("Thickness")}
              value={String(outlineWidth)}
              options={OUTLINE_WIDTHS.map(width => {
                const label = t("{n} px", { n: number.format(width) })
                return { value: String(width), label, icon: <ChoiceText>{label}</ChoiceText> }
              })}
              onChange={value => setOutlineWidth(OUTLINE_WIDTHS.find(width => String(width) === value) ?? 1)}
            />
          </div>
        )}
        {nest && (
          <div className={pairClass}>
            <span>{t("Text padding")}</span>
            <Choices
              label={t("Text padding")}
              value={textPadding}
              options={[
                { value: "standard", label: t("Standard"), icon: <ChoiceText>{t("Standard")}</ChoiceText> },
                { value: "compact", label: t("Compact"), icon: <ChoiceText>{t("Compact")}</ChoiceText> },
              ]}
              onChange={setTextPadding}
            />
          </div>
        )}
        {nest && (
          <div className={pairClass}>
            <span>{t("Service icon")}</span>
            {icon && <ServiceIconView icon={picture} side={BOX_ICON_SIDE} />}
            <ActionButton onClick={() => setPicking(true)}>{icon ? t("Change") : t("Choose")}</ActionButton>
            {icon && <ActionButton onClick={() => setIcon(undefined)}>{t("Remove")}</ActionButton>}
          </div>
        )}
        <div className={rowClass}>
          <ColorRow swatches={swatches} value={color} onPick={setColor} onClear={() => setColor(undefined)} />
          {outline && background && (
            <ActionButton onClick={() => setColor(background)}>{t("Match icon color")}</ActionButton>
          )}
        </div>
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}
