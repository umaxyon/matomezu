// シェイプのダイアログ: 追加と編集で同じ並び（キャプション・色）。絵は聞かない（置く絵はツールボックスで決まっている）。
// 色は色を選ぶポップアップで、ページのテーマの代表色か、好きな色を選ぶ。編集では、選んだ色を決める前から絵に重ねて見せる（ダイアログの下書き）。
// 置けない（紙からはみ出すなど）ときは閉じずに理由を出す。
// 追加は決めた項目の値を、開いた側が渡した置き方（ShapeAddArgs の place）に渡す（置く・選ぶ・断りの文は開いた側が持つ）。編集は絵の項目を、開いた側が渡した書き方（ShapeEditArgs の update）で書き換える
import { useCallback, useEffect, useId, useMemo, useState } from "react"
import type { ItemId, MessageKey } from "../../../core/catalog"
import { type ShapeAddArgs, type ShapeEditArgs, WRITTEN } from "../../../core/def/item"
import { NO_OUTERMOST } from "../../../core/folders-tree"
import { NO_ITEM } from "../../../core/placed"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useCatalog } from "../../../ui/store-context"
import { useItem } from "../../../ui/view-hooks"
import { ColorPicker, NO_COLOR } from "../dialog-host/ColorPicker"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton, Field, Form, Problem, rowClass } from "../dialog-host/FormParts"
import { NO_SWATCHES, useOutermostOf, usePageTheme, useSwatches } from "../item-parts/parts"
import { useDialogPreview } from "../item-parts/use-dialog-preview"
import { kit } from "../kit"
import { RichLineInput } from "../text/RichLineInput"
import { ART_FILL, type ArtProps, isArt } from "./art"

// 絵を置く追加のダイアログ（どの絵を置くかは、開いた側が place に閉じ込める）
export function AddArtDialog({ args, onClose }: DialogProps<ShapeAddArgs>) {
  const outermost = useOutermostOf()
  const pageTheme = usePageTheme()
  const add = (props: ArtProps) => {
    const no = args.place(props)
    if (no === WRITTEN) onClose()
    return no === WRITTEN ? null : no
  }
  return (
    <ArtDialog
      title={kit.message("Add picture")}
      submit={kit.message("Add")}
      start={{ caption: "" }}
      pageTheme={pageTheme}
      ready={outermost !== NO_OUTERMOST}
      onSubmit={add}
      onClose={onClose}
    />
  )
}

export function EditArtDialog({ args, onClose }: DialogProps<ShapeEditArgs>) {
  const outermost = useOutermostOf()
  const pageTheme = usePageTheme()
  const catalog = useCatalog().core
  // 開くのはシェイプ（ケイパビリティ @matomezu/base:art を持つ形。どのプラグインが作った物も）だけ
  const artIds = useMemo(() => [...catalog.items.values()].filter(isArt).map(d => d.id as ItemId), [catalog])
  const placed = useItem(args.page, args.item, artIds)
  const start = placed === NO_ITEM ? undefined : (placed.props as ArtProps)
  const show = useDialogPreview<Pick<ArtProps, "color">>(args.item)
  const preview = useCallback((color: ArtProps["color"] | null) => show(color === null ? null : { color }), [show])
  if (outermost === NO_OUTERMOST || !start) return null
  const update = (props: ArtProps) => {
    // 色の「なし」に戻したら、絵の色の項目を消す
    const refused = args.update({ ...props, color: props.color ?? null })
    if (refused === WRITTEN) onClose()
    return refused === WRITTEN ? null : refused
  }
  return (
    <ArtDialog
      title={kit.message("Edit picture")}
      submit={kit.message("OK")}
      start={start}
      pageTheme={pageTheme}
      ready
      onSubmit={update}
      onPreview={preview}
      onClose={onClose}
    />
  )
}

function ArtDialog({
  title,
  submit,
  start,
  pageTheme,
  ready,
  onSubmit,
  onPreview,
  onClose,
}: {
  title: MessageKey
  submit: MessageKey
  start: ArtProps
  pageTheme: string // ページのテーマの id（色の見本に使う）
  ready: boolean
  onSubmit: (props: ArtProps) => MessageKey | null // 断られたわけの文言（決められたら null）
  onPreview?: (color: ArtProps["color"] | null) => void // 色を選んだ（元の値に戻せば null。無ければ見せない）
  onClose: () => void
}) {
  const t = useMessages(kit)
  const form = useId()
  const [caption, setCaption] = useState(start.caption)
  const [color, setColor] = useState(start.color)
  // 色の見本: ページのテーマの代表色と、絵の色
  const swatches = useSwatches(pageTheme, ART_FILL)
  useEffect(() => {
    onPreview?.(color !== start.color ? color : null)
  }, [color, start.color, onPreview])
  const [refused, setRefused] = useState<MessageKey | null>(null) // 断られたわけの文言
  return (
    <Dialog
      title={t(title)}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready}>
            {t(submit)}
          </ActionButton>
        </>
      }
    >
      <Form
        id={form}
        ready={ready}
        onSubmit={() => {
          const no = onSubmit({ caption, ...(color ? { color } : {}) })
          setRefused(no)
        }}
      >
        <Field label={t("Caption")}>
          {id => <RichLineInput id={id} label={t("Caption")} value={caption} onChange={setCaption} />}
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
