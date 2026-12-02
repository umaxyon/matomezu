// 手紙と送信箱のレターの画像の並び: 縮めた絵を横に並べる。届いた郵便では押すと大きく見る（LETTER_IMAGE_DIALOG）。書くダイアログでは右上の × で外す
import { useMessages } from "../../../ui/i18n"
import { useActions } from "../../../ui/view-hooks"
import { useAssetUrl } from "../assets/hooks"
import { kit } from "../kit"
import { LETTER_IMAGE_DIALOG } from "./dialogs"
import styles from "./LetterImages.module.css"

export function LetterImages({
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
              onClick={() => openDialog(LETTER_IMAGE_DIALOG.id, { images, at })}
            >
              <img src={url(id)} alt="" />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}
