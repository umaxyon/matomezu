// 画像の並び（郵便の種類の shown が答えた物・送信箱のレターの物・アンサーシートの答えの物）: 縮めた絵を横に並べる。書く所では右上の × で外し、ほかでは押すと大きく見る。
// 大きく見るのは IMAGE_VIEW_DIALOG。ダイアログの中では、開いているダイアログを閉じないよう、その上に重ねる（ImageViewModal）
import { useState } from "react"
import { useInDialogView } from "../../../ui/dialog-view-scope"
import { useMessages } from "../../../ui/i18n"
import { useActions } from "../../../ui/view-hooks"
import { useAssetUrl } from "../assets/hooks"
import { kit } from "../kit"
import { IMAGE_VIEW_DIALOG } from "./dialogs"
import styles from "./ImageThumbs.module.css"
import { ImageViewModal } from "./ImageViewDialog"

export function ImageThumbs({
  images,
  onRemove,
}: {
  images: readonly string[]
  onRemove?: (id: string) => void // あれば × で外せる（押しても大きく見ない）
}) {
  const t = useMessages(kit)
  const url = useAssetUrl()
  const { openDialog } = useActions()
  const inDialog = useInDialogView()
  const [large, setLarge] = useState<number | null>(null) // ダイアログの上に重ねて大きく見ている画像の位置
  return (
    <>
      <ul className={styles.images} aria-label={t("Images")}>
        {images.map((id, at) => (
          <li key={id} className={styles.image}>
            {onRemove ? (
              <>
                <img src={url(id)} alt="" />
                <button
                  type="button"
                  className={styles.remove}
                  aria-label={t("Remove image {n}", { n: at + 1 })}
                  onClick={() => onRemove(id)}
                >
                  ×
                </button>
              </>
            ) : (
              <button
                type="button"
                className={styles.open}
                aria-label={t("Show image {n} large", { n: at + 1 })}
                onClick={() => (inDialog ? setLarge(at) : openDialog(IMAGE_VIEW_DIALOG.id, { images, at }))}
              >
                <img src={url(id)} alt="" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {large !== null && <ImageViewModal images={images} at={large} onClose={() => setLarge(null)} />}
    </>
  )
}
