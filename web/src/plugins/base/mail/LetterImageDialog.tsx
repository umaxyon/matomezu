// 郵便に添えた画像を大きく見るダイアログ: 並びの at 枚目を窓いっぱいに出し、前後の画像へ送る（1 枚なら送るボタンは無い）
import { useState } from "react"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useAssetUrl } from "../assets/hooks"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import styles from "./LetterImageDialog.module.css"

export function LetterImageDialog({ args, onClose }: DialogProps<{ images: readonly string[]; at: number }>) {
  const t = useMessages(kit)
  const url = useAssetUrl()
  const [at, setAt] = useState(Math.min(Math.max(0, args.at), args.images.length - 1))
  const many = args.images.length > 1
  const id = args.images[at]
  return (
    <Dialog
      title={t("Image {n} of {count}", { n: at + 1, count: args.images.length })}
      large
      onClose={onClose}
      actions={
        many && (
          <>
            <ActionButton disabled={at === 0} onClick={() => setAt(at - 1)}>
              {t("Previous image")}
            </ActionButton>
            <ActionButton disabled={at === args.images.length - 1} onClick={() => setAt(at + 1)}>
              {t("Next image")}
            </ActionButton>
          </>
        )
      }
    >
      <div className={styles.frame}>{id && <img className={styles.image} src={url(id)} alt="" />}</div>
    </Dialog>
  )
}
