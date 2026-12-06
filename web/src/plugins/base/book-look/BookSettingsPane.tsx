// 設定のダイアログのブックのタブ: ブックの鍵（バックヤードのブックは出さない）と、ブックの名前と、ブックが持つ設定の項目。
// どれも変えたらすぐ書く（名前は Enter か焦点が外れたとき）。名前が空か、同じ名前の物が在るなどで断られたら、打った文字を残して理由を下に出す。
// 鍵はすぐ book-lock・book-unlock を行う（認可ステップが止めていれば押せない）。認可ステップが book-update を止めていれば（ロックなど）鍵のほかを押せない

import { inBackyard } from "../../../core/entries"
import { NO_BOOK } from "../../../store/commands/def"
import { useMessages } from "../../../ui/i18n"
import { NO_REFUSAL } from "../../../ui/plugin"
import { useMatomezuState } from "../../../ui/store-context"
import { NO_PERMISSION, useAllowed, useBook, usePerform } from "../../../ui/view-hooks"
import { BOOK_UPDATE } from "../book-settings"
import { useSettingControls } from "../book-settings/SettingControls"
import { CommitTextField } from "../dialog-host/CommitTextField"
import { Fields, rowClass } from "../dialog-host/FormParts"
import { useEmptyName, useRefusalText, useToastRefused } from "../dialog-host/refusal-hooks"
import { kit } from "../kit"
import { BOOK_LOCK, BOOK_UNLOCK, LOCK } from "../lock"
import { LockToggle } from "../lock/LockToggle"
import { titleTaken } from "../utils/refusal"

export function BookSettingsPane() {
  const t = useMessages(kit)
  const book = useBook()
  const perform = usePerform()
  const toastRefused = useToastRefused()
  const refusalText = useRefusalText()
  const emptyName = useEmptyName()
  const update = useAllowed(BOOK_UPDATE.id)
  // 問いは開いているページも見るので、ロックが止めていても、ブックがロック中でなければ（ページのロック）押せる
  const bookLocked = book !== NO_BOOK && book.locked === true
  const lockable = useAllowed(bookLocked ? BOOK_UNLOCK.id : BOOK_LOCK.id).ok
  const blocked = !update.ok && update.permission !== NO_PERMISSION && !(update.permission === LOCK.id && !bookLocked)
  const settings = useSettingControls({ of: "outermost", book })
  const id = book === NO_BOOK ? undefined : book.id
  const yard = useMatomezuState(s => id !== undefined && inBackyard(s.folders, id))
  if (book === NO_BOOK) return null
  const locked = book.locked === true
  const lock = (on: boolean) => toastRefused(perform(on ? BOOK_LOCK.id : BOOK_UNLOCK.id, {}))
  const rename = (title: string) => {
    const empty = emptyName(title)
    if (empty !== NO_REFUSAL) return empty
    const done = perform(BOOK_UPDATE.id, { title })
    return titleTaken(done) ? t("The name is taken") : refusalText(done)
  }
  return (
    <Fields
      lead={
        !yard && (
          <div className={rowClass}>
            <span>{t(locked ? "Unlock book" : "Lock book")}</span>
            <LockToggle
              locked={locked}
              label={t(locked ? "Unlock book" : "Lock book")}
              onChange={lock}
              disabled={!lockable}
            />
          </div>
        )
      }
      disabled={blocked}
    >
      <CommitTextField label={t("Book name")} value={book.title} onCommit={rename} />
      {settings}
    </Fields>
  )
}
