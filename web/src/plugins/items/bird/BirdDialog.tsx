// 鳥の追加と編集のダイアログ: 鳥の種類・配色・向きを選び、キャプションを書く。編集では、選んだ物を決める前から紙の鳥に重ねて見せる
import { useEffect, useId, useState } from "react"
import { type MessageKey, NO_ITEM, type ShapeAddArgs, type ShapeEditArgs, WRITTEN } from "../../../plugin-api"
import { type DialogProps, useItem, useMessages } from "../../../plugin-api/ui"
import { BIRD_KIND_TSUNAGIDORI } from "../../base"
import {
  ActionButton,
  BirdKindPicks,
  BirdPalettePicks,
  BirdStill,
  Dialog,
  FacingPicks,
  Field,
  Form,
  Problem,
  RichLineInput,
  useDialogPreview,
} from "../../base/ui"
import { BIRD_SHAPE, BIRD_SIZE, type BirdProps } from "./bird"
import { kit } from "./kit"

type Look = Pick<BirdProps, "bird" | "palette" | "facing">
type Chosen = Omit<BirdProps, "figure">

const WIDTH = 420
const FACINGS = ["left", "front", "right"] as const // 左向きを左に、右向きを右に並べる
const FACING_SIZE = { w: BIRD_SIZE.w * 0.8, h: BIRD_SIZE.h * 0.8 }

export function AddBirdDialog({ args, onClose }: DialogProps<ShapeAddArgs>) {
  return (
    <BirdDialog
      title={kit.message("Add bird")}
      submit={kit.message("Add")}
      start={{ bird: BIRD_KIND_TSUNAGIDORI.id, caption: "" }}
      onSubmit={args.place}
      onClose={onClose}
    />
  )
}

export function EditBirdDialog({ args, onClose }: DialogProps<ShapeEditArgs>) {
  const placed = useItem(args.page, args.item, BIRD_SHAPE.id)
  const preview = useDialogPreview<Look>(args.item)
  if (placed === NO_ITEM) return null
  return (
    <BirdDialog
      title={kit.message("Edit bird")}
      submit={kit.message("OK")}
      start={placed.props}
      onSubmit={args.update}
      onPreview={preview}
      onClose={onClose}
    />
  )
}

function BirdDialog({
  title,
  submit,
  start,
  onSubmit,
  onPreview,
  onClose,
}: {
  title: MessageKey
  submit: MessageKey
  start: Chosen
  onSubmit: (props: Chosen) => MessageKey | typeof WRITTEN
  onPreview?: (look: Look | null) => void // 鳥・配色・向きを選んだ（元の値に戻せば null）
  onClose: () => void
}) {
  const t = useMessages(kit)
  const form = useId()
  const [bird, setBird] = useState(start.bird)
  const [palette, setPalette] = useState(start.palette)
  const [facing, setFacing] = useState(start.facing)
  const [caption, setCaption] = useState(start.caption)
  const [refused, setRefused] = useState<MessageKey | null>(null)
  useEffect(() => {
    const changed = bird !== start.bird || palette !== start.palette || facing !== start.facing
    onPreview?.(changed ? { bird, palette, facing } : null)
  }, [bird, palette, facing, start.bird, start.palette, start.facing, onPreview])
  return (
    <Dialog
      title={t(title)}
      width={WIDTH}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary>
            {t(submit)}
          </ActionButton>
        </>
      }
    >
      <Form
        id={form}
        ready
        onSubmit={() => {
          const no = onSubmit({ bird, caption, ...(palette ? { palette } : {}), ...(facing ? { facing } : {}) })
          if (no === WRITTEN) onClose()
          else setRefused(no)
        }}
      >
        <Field label={t("Bird")}>{() => <BirdKindPicks bird={bird} palette={palette} onPick={setBird} />}</Field>
        <Field label={t("Palette")}>
          {() => <BirdPalettePicks bird={bird} palette={palette} onPick={setPalette} />}
        </Field>
        <Field label={t("Facing")}>
          {() => (
            <FacingPicks
              facings={FACINGS}
              value={facing ?? "front"}
              onPick={setFacing}
              draw={f => <BirdStill bird={bird} palette={palette} facing={f} size={FACING_SIZE} />}
            />
          )}
        </Field>
        <Field label={t("Caption")}>
          {id => <RichLineInput id={id} label={t("Caption")} value={caption} onChange={setCaption} />}
        </Field>
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}
