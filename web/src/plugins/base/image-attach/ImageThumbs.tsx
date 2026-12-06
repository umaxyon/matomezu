// 画像の並び（郵便の種類の shown が答えた物・送信箱のレターの物・アンサーシートの答えの物）: 縮めた絵を横に並べる。書く所では右上の × で外し、ほかでは押すと大きく見る（IMAGE_VIEW_DIALOG）
import { useMessages } from "../../../ui/i18n"
import { useActions } from "../../../ui/view-hooks"
import { useAssetUrl } from "../assets/hooks"
import { kit } from "../kit"
import { IMAGE_VIEW_DIALOG } from "./dialogs"
import styles from "./ImageThumbs.module.css"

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
  return (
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
              onClick={() => openDialog(IMAGE_VIEW_DIALOG.id, { images, at })}
            >
              <img src={url(id)} alt="" />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}
