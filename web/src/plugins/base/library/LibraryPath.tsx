// 書庫の画面のパンくず: 書庫ホームから、中身を出しているフォルダまでの道
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import { EmojiText } from "../text/EmojiText"
import { useNameOf } from "./hooks"
import styles from "./LibraryView.module.css"
import { NO_TITLE } from "./library-rows"

// folder: 中身を出しているフォルダ。path・titles: 道のフォルダの id と名前（同じ並び）
export function LibraryPath({
  folder,
  path,
  titles,
  onEnter,
}: {
  folder: string
  path: readonly string[]
  titles: readonly string[]
  onEnter(folder: string): void
}) {
  const t = useMessages(kit)
  const nameOf = useNameOf()
  return (
    <nav className={styles.path} aria-label={t("Where it is")}>
      {path.map((id, i) => (
        <span key={id}>
          {i > 0 && <span className={styles.sep}>›</span>}
          <button
            type="button"
            className={styles.crumb}
            aria-current={id === folder ? "true" : undefined}
            onClick={() => onEnter(id)}
          >
            <EmojiText text={nameOf({ id, title: titles[i] ?? NO_TITLE })} />
          </button>
        </span>
      ))}
    </nav>
  )
}
