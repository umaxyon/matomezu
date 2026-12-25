// 「箱か絵を選ぶ」のダイアログ: ライフラインの名前を箱で描くか、シェイプの絵かサービスアイコンの下に描くかを選ぶ。
// 確定でアクション lifeline-update を行う（箱は picture を消す）。断られたら、閉じずに理由を出す
import { type ReactNode, useId, useState } from "react"
import { type MessageKey, NO_PAGE } from "../../../plugin-api"
import {
  type DialogProps,
  useCoreCatalog,
  useMessages,
  usePageById,
  usePerform,
  useT,
  useUiCatalog,
} from "../../../plugin-api/ui"
import { NO_SERVICE_ICON, refusalMessage } from "../../base"
import { ActionButton, Dialog, Form, Problem, ServiceIconPicker, useScreenRegionRef } from "../../base/ui"
import { LIFELINE_UPDATE } from "./actions"
import { kit } from "./kit"
import styles from "./PictureDialog.module.css"
import { type Picture, pictureShapes, samePicture } from "./picture"
import { sequenceOf } from "./steps"

const WIDTH = 560

export function PictureDialog({ args, onClose }: DialogProps<{ page: string; lifeline: string }>) {
  const t = useMessages(kit)
  const tr = useT() // シェイプの題は、ほかのプラグインの文言
  const form = useId()
  const catalog = useCoreCatalog()
  const icons = useUiCatalog().items
  const page = usePageById(args.page)
  const lifeline = sequenceOf(page)?.lifelines.find(l => l.id === args.lifeline)
  const perform = usePerform()
  const [picture, setPicture] = useState<Picture | undefined>(lifeline?.picture)
  const [refused, setRefused] = useState<MessageKey | null>(null) // 断られたわけの文言
  if (page === NO_PAGE || !lifeline) return null
  const shape = picture && "shape" in picture ? picture.shape : undefined
  const service = picture && "serviceIcon" in picture ? picture.serviceIcon : NO_SERVICE_ICON
  const submit = () => {
    if (samePicture(picture, lifeline.picture)) return onClose()
    const done = perform(LIFELINE_UPDATE.id, { lifeline: lifeline.id, picture: picture ?? null }, { page: page.id })
    if (done.ok) onClose()
    else setRefused(refusalMessage(catalog, done, kit.message("Does not fit on the paper")))
  }
  return (
    <Dialog
      title={t("Box or picture")}
      width={WIDTH}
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
        <PictureGrid>
          <button type="button" className={styles.cell} aria-pressed={!picture} onClick={() => setPicture(undefined)}>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <rect x="2" y="7" width="20" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            <span>{t("Box")}</span>
          </button>
          {pictureShapes(catalog).map(d => (
            <button
              key={d.id}
              type="button"
              className={styles.cell}
              aria-pressed={d.id === shape}
              onClick={() => setPicture({ shape: d.id })}
            >
              {icons.get(d.id)?.icon}
              <span>{tr(d.title)}</span>
            </button>
          ))}
        </PictureGrid>
        <ServiceIconPicker value={service} onPick={i => setPicture({ serviceIcon: i.id })} />
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}

// 箱とシェイプの格子（スクロールする画面区画。画面区画は、ダイアログの中で描く部品だけが名乗れる）
function PictureGrid({ children }: { children: ReactNode }) {
  return (
    <div ref={useScreenRegionRef(kit.name("lifeline-pictures"))} className={styles.grid}>
      {children}
    </div>
  )
}
