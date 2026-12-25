// お気に入りのフォルダの中身の代わりに出す一覧: 入れた順のお気に入り（base の映す行の一覧）と、行の右の ★（押すとお気に入りから外す）
import { useCommand, useMessages } from "../../plugin-api/ui"
import { type ShownListRow, ShownRowsList, useAnchorsScroll } from "../base/ui"
import { FAVORITES_FOLDER } from "."
import styles from "./FavoritesView.module.css"
import { kit } from "./kit"
import { FilledStar } from "./star"

export function FavoritesView() {
  const scroll = useAnchorsScroll(kit.name("favorites-list")) // 中の物の伝言や印を、スクロールで見えている所だけに出す
  const t = useMessages(kit)
  const remove = useCommand(kit.name("favorite-row-remove"))
  return (
    <div ref={scroll} className={styles.view}>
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
              <FilledStar />
            </button>
          )
        }
      />
    </div>
  )
}
