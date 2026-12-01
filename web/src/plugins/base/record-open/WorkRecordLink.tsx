// ブック book が作業のレコードのワーカーブックなら、その作業のレコードへのリンク（「種類の題「短く呼ぶ名前」へ →」。例: チケット「M-0106」へ →）。
// 押すと、その種類のレコードの開き方で開く（開き方を選ばせるなら、押した所の下に吹き出しで出す）。
// ワーカーブックでない・作業のレコードの名前が引けない（レコードが無い・種類が名前を答えない）・その種類の開き方が置かれていなければ、何も描かない
import { useCallback, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { useMessages, useT } from "../../../ui/i18n"
import { PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { kit } from "../kit"
import { type BookWork, bookWorkOf } from "../participant/activity"
import { EmojiText } from "../text/EmojiText"
import { belowOf, type Choice, ChoiceBubble } from "../utils/ChoiceBubble"
import { NO_RECORD_PARENT, openerOrigin, type RecordOpener, type RecordRef, useRecordOpener } from "./hooks"
import styles from "./WorkRecordLink.module.css"

// ブック book が作業のレコードのワーカーブックなら、その作業のレコードの種類・id・短く呼ぶ名前（例: M-0106）。
// ワーカーブックでない・名前が引けなければ、subject が空
export function useBookWork(book: string): BookWork {
  const catalog = useCatalog().core
  return useMatomezuState(useShallow(s => bookWorkOf(catalog, s.folders, s.records, book)))
}

export function WorkRecordLink({ book }: { book: string }) {
  const found = useBookWork(book)
  const opener = useRecordOpener(found.subject)
  if (found.subject === "" || !opener) return null
  // 種類の開き方のフックが投げたら、リンクを出さない
  return (
    <PluginViewBoundary origin={openerOrigin(found.subject)} fallback={null}>
      <Link opener={opener} to={{ kind: found.subject, id: found.id, of: NO_RECORD_PARENT }} label={found.label} />
    </PluginViewBoundary>
  )
}

function Link({ opener, to, label }: { opener: RecordOpener; to: RecordRef; label: string }) {
  const t = useMessages(kit)
  const tt = useT()
  const kind = useCatalog().core.subjects.get(to.kind)
  const open = opener.useOpen()
  const [asked, setAsked] = useState<{ choices: readonly Choice[]; at: { x: number; y: number } } | null>(null)
  const close = useCallback(() => setAsked(null), [])
  return (
    <>
      <button
        type="button"
        className={styles.link}
        onClick={e => {
          const opened = open(to)
          if (opened === "opened") return
          setAsked({ choices: opened, at: e.detail === 0 ? belowOf(e.currentTarget) : { x: e.clientX, y: e.clientY } })
        }}
      >
        <EmojiText text={t("Go to {kind} “{name}”", { kind: kind ? tt(kind.title) : "", name: label })} />
        <span aria-hidden="true"> →</span>
      </button>
      {asked ? <ChoiceBubble at={asked.at} choices={asked.choices} onClose={close} /> : null}
    </>
  )
}
