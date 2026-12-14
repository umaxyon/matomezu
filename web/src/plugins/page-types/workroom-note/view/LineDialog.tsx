// 行を書くダイアログ: 文と置き場（ワークルームノートか運用ノート）を選び、保存で足すか直す（置き場を変えると、もう片方のノートへ移る。
// 管理者ノートとプロジェクトの管理者ノートは、置き場を選ばない）。
// 書いたあとの置き場のノートが上限を超えて前より増えるなら、保存を押せなくし、何字超えるかを出す（アクションも同じ数え方で断る）
import { useState } from "react"
import {
  type DialogProps,
  useActions,
  useCoreCatalog,
  useMessages,
  useSettings,
  useUnfinishedText,
} from "../../../../plugin-api/ui"
import { numberText, refusalMessage } from "../../../base"
import { ActionButton, Dialog, TextArea } from "../../../base/ui"
import { NOTE_LINE_ADD, NOTE_LINE_UPDATE } from "../actions"
import type { LineDialogArgs } from "../dialogs"
import { kit } from "../kit"
import { NOTE_LINE, overLimitOf } from "../line"
import { type NoteKind, WORKROOM_KINDS } from "../note"
import styles from "./NoteView.module.css"
import { useNoteLimit, useNoteLines } from "./useNoteLines"
import { useNotePages } from "./useNotePages"

const KIND_TITLES = {
  workroom: "Workroom note",
  operations: "Operations note",
  admin: "Administrator's note",
  "project-admin": "Administrator's note",
} as const

export function LineDialog({ args, onClose }: DialogProps<LineDialogArgs>) {
  const { lang } = useSettings()
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { perform, showToast } = useActions()
  const pages = useNotePages(args.book)
  const [kind, setKind] = useState<NoteKind>(args.kind)
  const from = useNoteLines(pages[args.kind] ?? "")
  const editing = args.line === undefined ? undefined : from.find(l => l.id === args.line)
  // 文は書きかけ置き場にも預ける（読み直したあと、同じ行を書くダイアログを開くと戻る。足すときはノートのページに向ける）
  const on =
    args.line === undefined
      ? { page: pages[args.kind] ?? args.book }
      : { record: { kind: NOTE_LINE.id, id: args.line } }
  const [text, setText, settle] = useUnfinishedText(kit, { on, form: "text" }, editing?.text ?? "")
  const to = useNoteLines(pages[kind] ?? "")
  const limit = useNoteLimit(kind)
  const counted = overLimitOf(to, { id: args.line ?? "", text: text.trim() }, limit)
  const over = counted.refused ? counted.after - limit : 0
  const save = () => {
    const trimmed = text.trim()
    const done =
      args.line === undefined
        ? perform(NOTE_LINE_ADD.id, { kind, text: trimmed, ...args.to })
        : perform(NOTE_LINE_UPDATE.id, { line: args.line, text: trimmed, ...(kind !== args.kind ? { kind } : {}) })
    if (!done.ok) {
      showToast({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Could not write the line")) })
      return
    }
    settle()
    onClose()
  }
  return (
    <Dialog title={t(args.line === undefined ? "Add a line" : "Edit line")} width={480} onClose={onClose}>
      <TextArea className={styles.field} value={text} onChange={e => setText(e.currentTarget.value)} rows={3} />
      {"workroom" in args.to ? (
        <label className={styles.row}>
          {t("Note")}
          <select value={kind} onChange={e => setKind(e.currentTarget.value as NoteKind)}>
            {WORKROOM_KINDS.map(k => (
              <option key={k} value={k}>
                {t(KIND_TITLES[k])}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {over > 0 ? (
        <p className={styles.error}>
          {t("Over the limit of the {note} ({limit} characters) by {over}", {
            note: t(KIND_TITLES[kind]),
            limit: numberText(limit, lang),
            over: numberText(over, lang),
          })}
        </p>
      ) : null}
      <div className={styles.dialogButtons}>
        <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
        <ActionButton disabled={text.trim() === "" || over > 0} onClick={save}>
          {t("Save")}
        </ActionButton>
      </div>
    </Dialog>
  )
}
