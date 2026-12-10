// お気に入りのフォルダの中身の代わりに出す一覧: 入れた順のお気に入り（base の映す行の一覧）と、行の右の ★（押すとお気に入りから外す）
import { useCommand, useMessages } from "../../plugin-api/ui"
import { type ShownListRow, ShownRowsList } from "../base/ui"
import { FAVORITES_FOLDER } from "."
import styles from "./FavoritesView.module.css"
import { kit } from "./kit"

export function FavoritesView() {
  const t = useMessages(kit)
  const remove = useCommand(kit.name("favorite-row-remove"))
  return (
    <div className={styles.view}>
      <ShownRowsList
        folder={FAVORITES_FOLDER.id}
        label={t("Favorites")}
        end={(row: ShownListRow) =>
          remove.shown && (
            <button
              type="button"
              className={styles.star}
              disabled={!remove.enabled}
              aria-label={t("Remove from favorites")}
              title={t("Remove from favorites")}
              onClick={() => remove.run({ record: row.shownRow })}
            >
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M8 1.5l1.9 4 4.4.5-3.3 3 .9 4.3L8 11.1l-3.9 2.2.9-4.3-3.3-3 4.4-.5z" fill="currentColor" />
              </svg>
            </button>
          )
        }
      />
    </div>
  )
}
