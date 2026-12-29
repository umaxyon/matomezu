// 伝言の書きかけを、書きかけ置き場に預ける。スタンドが出ていない間（別のページなどへ移っている間）も、NOTE_STAND が同じ伝言の同じ文を持っていれば残す
import { NO_STATE } from "../../../core/def/plugin-state"
import { unfinishedKey } from "../../../core/unfinished"
import { useReadPluginState } from "../../../ui/plugin-state-hooks"
import { useHoldUnfinishedWhileWritten } from "../../../ui/unfinished-hooks"
import { kit } from "../kit"
import { unfinishedOnOf } from "./note-on"
import { isNewNote, NOTE_STAND, type NoteStandState } from "./note-stand"

const atOf = (stand: NoteStandState) => ({
  on: unfinishedOnOf(stand.on),
  form: isNewNote(stand) ? "new-note" : `note:${stand.note}`,
})

// stand で書いている文 text を預ける。saved は保存した文（新しく書く伝言なら空）、restore は戻った文を入れる関数
export function useHoldNote(stand: NoteStandState, saved: string, text: string, restore: (text: string) => void) {
  const read = useReadPluginState(kit, NOTE_STAND)
  const at = atOf(stand)
  const key = unfinishedKey({ plugin: kit.id, ...at })
  useHoldUnfinishedWhileWritten(kit, at, saved, text, restore, held => {
    const now = read()
    return now !== NO_STATE && now.text === held && unfinishedKey({ plugin: kit.id, ...atOf(now) }) === key
  })
}
