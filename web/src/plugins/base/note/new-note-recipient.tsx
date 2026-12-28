// 新しく書く伝言のスタンドが選んでいるものとして出す、タブと送り先（決め方は first-recipient.tsx の directChoice）。この窓で前に選んだ送り先（NOTE_LAST_RECIPIENT）は、スタンドの見た目ではここだけで読み書きする
import { useEffect, useState } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { useMessages } from "../../../ui/i18n"
import { usePluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { kit } from "../kit"
import { useAdminRoom, useWorkroomRows } from "../participant/hooks"
import { NO_OCCUPANT } from "../participant/rows"
import { directChoice, useFirstRecipient } from "./first-recipient"
import { type NewNoteState, NO_RECIPIENT, NOTE_LAST_RECIPIENT, NOTE_STAND, type NoteTab } from "./note-stand"

// スタンド stand のタブ tab と送り先 recipient、それが空室か vacant、送れない理由 vacancy、選ぶ元のワークルームの行 rows と管理者 admin、選び直す関数。
// 選んでいる物は stand に書いておく（描いたあとに今の stand から書くので、書きかけを戻す useHoldUnfinished より前に呼ぶ。後だと戻した文を消す）
export function useNewNoteRecipient(stand: NewNoteState) {
  const t = useMessages(kit)
  const set = useSetPluginState(kit, NOTE_STAND)
  const setLast = useSetPluginState(kit, NOTE_LAST_RECIPIENT)
  const last = usePluginState(kit, NOTE_LAST_RECIPIENT)
  const rows = useWorkroomRows()
  const admin = useAdminRoom()
  const occupied = rows.filter(r => r.participant !== NO_OCCUPANT).map(r => r.room.id)
  // 開いたときは、覚えた送り先が空室なら選ばない（空室でない先頭になる）。開いてから選び直した空室はそのまま
  const [opening, setOpening] = useState(true)
  useEffect(() => setOpening(false), [])
  const first = useFirstRecipient(stand.on)
  const { tab, workroom: direct } = directChoice(stand, {
    first,
    hasAdmin: admin !== undefined,
    opening,
    rooms: rows.map(r => r.room.id),
    occupied,
  })
  const recipient = tab === "admin" ? (admin ?? NO_RECIPIENT) : direct
  const vacant = !occupied.includes(recipient)
  // 送り先に AI がいないときの理由（いれば undefined）
  const vacancy =
    tab === "admin"
      ? admin === undefined
        ? t("There is no administrator")
        : vacant
          ? t("No AI is in the administrator's workroom")
          : undefined
      : vacant && recipient !== NO_RECIPIENT
        ? t("Vacant room")
        : undefined
  // 選んでいるものとして出すタブと送り先を、送るコマンドが読む値に書いておく（空室へ送らないのはコマンドが参加者を読んで決める）
  useEffect(() => {
    if (recipient !== stand.workroom || tab !== stand.tab || first !== stand.first)
      set({ ...stand, workroom: recipient, tab, first })
  }, [recipient, tab, first, stand, set])
  const chooseTab = (next: NoteTab) =>
    // 個別指示へ移ると、初めの送り先が決まっていればそれを、無ければこの窓で前に選んだ送り先を選んでおく（管理者経由の間は、送り先に管理者を書いている）
    // （空室なら選ばない）
    set({
      ...stand,
      tab: next,
      ...(next === "direct" && first !== undefined
        ? { workroom: first }
        : next === "direct" && last !== NO_STATE && { workroom: occupied.includes(last) ? last : NO_RECIPIENT }),
    })
  const chooseRecipient = (workroom: string) => {
    set({ ...stand, workroom })
    setLast(workroom)
  }
  // 「示す」で付けた送り先を、前に選んだ送り先として覚える（決まっている初めの送り先なら変えない）
  const rememberRecipient = () => {
    if (tab === "direct" && recipient !== first) setLast(recipient)
  }
  return { tab, recipient, vacant, vacancy, rows, admin, chooseTab, chooseRecipient, rememberRecipient }
}
