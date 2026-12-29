// 画像を大きく見る: 並びの at 枚目を窓いっぱいに出し、前後の画像へ送る（1 枚なら送るボタンは無い）。
// ダイアログ（ImageViewDialog）と、開いているダイアログの上に重ねるモーダル（ImageViewModal）がある
import { type ReactNode, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useAssetUrl } from "../assets/hooks"
import { LargeModal } from "../dialog-host/Confirm"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import styles from "./ImageViewDialog.module.css"

interface ViewedImages {
  images: readonly string[]
  at: number
}

export function ImageViewDialog({ args, onClose }: DialogProps<ViewedImages>) {
  const { title, actions, image } = useImageView(args)
  return (
    <Dialog title={title} large onClose={onClose} actions={actions}>
      {image}
    </Dialog>
  )
}

export function ImageViewModal({ onClose, ...viewed }: ViewedImages & { onClose: () => void }) {
  const { title, actions, image } = useImageView(viewed)
  return (
    <LargeModal title={title} onClose={onClose} actions={actions}>
      {image}
    </LargeModal>
  )
}

// 題名と、前後へ送るボタンと、今の画像
function useImageView({ images, at: first }: ViewedImages): { title: string; actions: ReactNode; image: ReactNode } {
  const t = useMessages(kit)
  const url = useAssetUrl()
  const [at, setAt] = useState(Math.min(Math.max(0, first), images.length - 1))
  const id = images[at]
  return {
    title: t("Image {n} of {count}", { n: at + 1, count: images.length }),
    actions: images.length > 1 && (
      <>
        <ActionButton disabled={at === 0} onClick={() => setAt(at - 1)}>
          {t("Previous image")}
        </ActionButton>
        <ActionButton disabled={at === images.length - 1} onClick={() => setAt(at + 1)}>
          {t("Next image")}
        </ActionButton>
      </>
    ),
    image: <div className={styles.frame}>{id && <img className={styles.image} src={url(id)} alt="" />}</div>,
  }
}
