// シェイプのダイアログ: 追加と編集で同じ並び（キャプション・色と、向きを選べる絵なら向き）。絵は聞かない（置く絵はツールボックスで決まっている）。
// 色は色を選ぶポップアップで、ページのテーマの代表色か、好きな色を選ぶ。編集では、選んだ色を決める前から絵に重ねて見せる（ダイアログの下書き）。
// 置けない（紙からはみ出すなど）ときは閉じずに理由を出す。
// 追加は決めた項目の値を、開いた側が渡した置き方（ShapeAddArgs の place）に渡す（置く・選ぶ・断りの文は開いた側が持つ）。編集は絵の項目を、開いた側が渡した書き方（ShapeEditArgs の update）で書き換える
import { useEffect, useId, useMemo, useState } from "react"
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
import { FacingPicture } from "./ArtView"
import { ART_FILL, type ArtProps, isArt } from "./art"
import { FacingPicks } from "./FacingPicks"
import type { Picture } from "./picture"

// 絵を置く追加のダイアログ（どの絵を置くかは、開いた側が place に閉じ込める）。picture は置く絵（無ければ、向きと絵が自分で決める色を出さない）
export function AddArtDialog({ args, onClose, picture }: DialogProps<ShapeAddArgs> & { picture?: Picture }) {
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
      picture={picture}
      pageTheme={pageTheme}
      ready={outermost !== NO_OUTERMOST}
      onSubmit={add}
      onClose={onClose}
    />
  )
}

// 絵 picture の追加のダイアログ
export const addArtDialogOf = (picture: Picture) =>
  function AddPictureDialog(props: DialogProps<ShapeAddArgs>) {
    return <AddArtDialog {...props} picture={picture} />
  }

export function EditArtDialog({ args, onClose }: DialogProps<ShapeEditArgs>) {
  const outermost = useOutermostOf()
  const pageTheme = usePageTheme()
  const catalog = useCatalog().core
  // 開くのはシェイプ（ケイパビリティ @matomezu/base:art を持つ形。どのプラグインが作った物も）だけ
  const artIds = useMemo(() => [...catalog.items.values()].filter(isArt).map(d => d.id as ItemId), [catalog])
  const placed = useItem(args.page, args.item, artIds)
  const start = placed === NO_ITEM ? undefined : (placed.props as ArtProps)
  const preview = useDialogPreview<Look>(args.item)
  if (outermost === NO_OUTERMOST || placed === NO_ITEM || !start) return null
  const def = catalog.items.get(placed.item)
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
      picture={def?.kind === "shape" ? def.picture : undefined}
      pageTheme={pageTheme}
      ready
      onSubmit={update}
      onPreview={preview}
      onClose={onClose}
    />
  )
}

type Look = Pick<ArtProps, "color" | "facing">
const SIDES = ["left", "right"] as const // 左に左向き、右に右向きを並べる
const FACING_HEIGHT = 30 // 向きを選ぶ並びの絵の高さ（px）

function ArtDialog({
  title,
  submit,
  start,
  picture,
  pageTheme,
  ready,
  onSubmit,
  onPreview,
  onClose,
}: {
  title: MessageKey
  submit: MessageKey
  start: ArtProps
  picture: Picture | undefined
  pageTheme: string // ページのテーマの id（色の見本に使う）
  ready: boolean
  onSubmit: (props: ArtProps) => MessageKey | null // 断られたわけの文言（決められたら null）
  onPreview?: (look: Look | null) => void // 色か向きを選んだ（元の値に戻せば null。無ければ見せない）
  onClose: () => void
}) {
  const t = useMessages(kit)
  const form = useId()
  const [caption, setCaption] = useState(start.caption)
  const [color, setColor] = useState(start.color)
  const [facing, setFacing] = useState(start.facing)
  // 色の見本: ページのテーマの代表色と、絵の色
  const swatches = useSwatches(pageTheme, ART_FILL)
  useEffect(() => {
    onPreview?.(color !== start.color || facing !== start.facing ? { color, facing } : null)
  }, [color, facing, start.color, start.facing, onPreview])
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
          const no = onSubmit({ caption, ...(color ? { color } : {}), ...(facing ? { facing } : {}) })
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
              none={picture?.colors?.fill ?? swatches.none}
              onChange={c => setColor(c === NO_COLOR ? undefined : c)}
            />
          </div>
        )}
        {picture?.facings && (
          <div className={rowClass}>
            <span>{t("Facing")}</span>
            <FacingPicks
              facings={SIDES}
              value={facing ?? picture.facings[0]}
              onPick={setFacing}
              draw={f => (
                <FacingPicture picture={picture} color={color} height={FACING_HEIGHT} flipped={f === "left"} />
              )}
            />
          </div>
        )}
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}
