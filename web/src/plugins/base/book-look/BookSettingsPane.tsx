// 基本設定のダイアログのブックのタブ: ブックの鍵（バックヤードのブックは出さない）と、ブックの名前と、ブックが持つ設定の項目。
// バックヤードのブック（ワーカーブックなど）の名前は、アクションが変えない（perform が断る）ので、書けない文字で出す。
// どれも変えたらすぐ書く（名前は Enter か焦点が外れたとき）。名前が空か、同じ名前の物が在るなどで断られたら、打った文字を残して理由を下に出す。
// 鍵はすぐ book-lock・book-unlock を行う（認可ステップが止めていれば押せない）。認可ステップが book-update を止めていれば（ロックなど）鍵のほかを押せない

import { NO_BOOK } from "../../../store/commands/def"
import { useMessages } from "../../../ui/i18n"
import { NO_BACKYARD_ENTRY, useBackyardEntry } from "../../../ui/record-hooks"
import { NO_PERMISSION, useAllowed, useBook, usePerform } from "../../../ui/view-hooks"
import { BOOK_UPDATE } from "../book-settings"
import { useSettingControls } from "../book-settings/SettingControls"
import { CommitTextField } from "../dialog-host/CommitTextField"
import { Fields, Line, lineTextClass } from "../dialog-host/FormParts"
import { useToastRefused } from "../dialog-host/refusal-hooks"
import { SettingLinePlace } from "../dialog-host/SettingLine"
import { kit } from "../kit"
import { BOOK_LOCK, BOOK_UNLOCK, LOCK } from "../lock"
import { LockToggle } from "../lock/LockToggle"
import { OneLineText } from "../text/OneLineText"
import { titleTaken } from "../utils/refusal"

export function BookSettingsPane() {
  const t = useMessages(kit)
  const book = useBook()
  const perform = usePerform()
  const toastRefused = useToastRefused()
  const update = useAllowed(BOOK_UPDATE.id)
  // 問いは開いているページも見るので、ロックが止めていても、ブックがロック中でなければ（ページのロック）押せる
  const bookLocked = book !== NO_BOOK && book.locked === true
  const lockable = useAllowed(bookLocked ? BOOK_UNLOCK.id : BOOK_LOCK.id).ok
  const blocked = !update.ok && update.permission !== NO_PERMISSION && !(update.permission === LOCK.id && !bookLocked)
  const settings = useSettingControls({ of: "outermost", book })
  const yard = useBackyardEntry(book) !== NO_BACKYARD_ENTRY
  if (book === NO_BOOK) return null
  const locked = book.locked === true
  const lock = (on: boolean) => toastRefused(perform(on ? BOOK_LOCK.id : BOOK_UNLOCK.id, {}))
  // 同じ名前の物があって断られたら、そう知らせる
  const rename = (title: string) => {
    const done = perform(BOOK_UPDATE.id, { title })
    return titleTaken(done) ? { ...done, message: kit.message("The name is taken") } : done
  }
  return (
    <Fields
      lead={
        // 名前の行は、押せなくする入れ物の外に置く（鍵は認可ステップが book-update を止めていても押せる。ロックを外すため）
        yard ? (
          <Line label={t("Name")}>
            <OneLineText className={lineTextClass} text={book.title} />
          </Line>
        ) : (
          <CommitTextField
            label={t("Name")}
            value={book.title}
            required
            disabled={blocked}
            line
            after={
              <LockToggle
                locked={locked}
                label={t(locked ? "Unlock book" : "Lock book")}
                onChange={lock}
                disabled={!lockable}
              />
            }
            onCommit={rename}
          />
        )
      }
      disabled={blocked}
    >
      <SettingLinePlace mode="line">{settings}</SettingLinePlace>
    </Fields>
  )
}
