// サービスアイコンの追加と編集のダイアログ: 絵を選び、キャプションを書く。キャプションには選んだ絵の呼び名が入り、書き換えた字は絵を替えても残す
import { useId, useState } from "react"
import { type MessageKey, NO_ITEM, type ShapeAddArgs, type ShapeEditArgs, WRITTEN } from "../../../plugin-api"
import { type DialogProps, useCoreCatalog, useItem, useMessages } from "../../../plugin-api/ui"
import { NO_SERVICE_ICON, type ServiceIcon, serviceIconOf } from "../../base"
import { ActionButton, Dialog, Field, Form, Problem, RichLineInput, ServiceIconPicker } from "../../base/ui"
import { kit } from "./kit"
import { captionOnPick, SERVICE_ICON_SHAPE, type ServiceIconProps } from "./service-icon"

type Picked = Pick<ServiceIconProps, "icon" | "caption">
const WIDTH = 520

export function AddServiceIconDialog({ args, onClose }: DialogProps<ShapeAddArgs>) {
  return (
    <ServiceIconDialog
      title={kit.message("Add service icon")}
      submit={kit.message("Add")}
      start={{ icon: NO_SERVICE_ICON, caption: "" }}
      onSubmit={args.place}
      onClose={onClose}
    />
  )
}

export function EditServiceIconDialog({ args, onClose }: DialogProps<ShapeEditArgs>) {
  const placed = useItem(args.page, args.item, SERVICE_ICON_SHAPE.id)
  if (placed === NO_ITEM) return null
  return (
    <ServiceIconDialog
      title={kit.message("Edit service icon")}
      submit={kit.message("OK")}
      start={placed.props}
      onSubmit={args.update}
      onClose={onClose}
    />
  )
}

function ServiceIconDialog({
  title,
  submit,
  start,
  onSubmit,
  onClose,
}: {
  title: MessageKey
  submit: MessageKey
  start: { icon: string; caption: string }
  onSubmit: (props: Picked) => MessageKey | typeof WRITTEN
  onClose: () => void
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const form = useId()
  const [icon, setIcon] = useState(start.icon)
  const [caption, setCaption] = useState(start.caption)
  const [refused, setRefused] = useState<MessageKey | null>(null)
  const pick = (now: ServiceIcon) => {
    setCaption(captionOnPick(caption, serviceIconOf(catalog, icon), now))
    setIcon(now.id)
  }
  return (
    <Dialog
      title={t(title)}
      width={WIDTH}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={icon === NO_SERVICE_ICON}>
            {t(submit)}
          </ActionButton>
        </>
      }
    >
      <Form
        id={form}
        ready={icon !== NO_SERVICE_ICON}
        onSubmit={() => {
          if (icon === NO_SERVICE_ICON) return
          const no = onSubmit({ icon, caption })
          if (no === WRITTEN) onClose()
          else setRefused(no)
        }}
      >
        <ServiceIconPicker value={icon} onPick={pick} />
        <Field label={t("Caption")}>
          {id => <RichLineInput id={id} label={t("Caption")} value={caption} onChange={setCaption} />}
        </Field>
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}
