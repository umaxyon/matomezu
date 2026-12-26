// 行を書くダイアログ: 文と置き場（ワークルームノートか運用ノート）を選び、保存で足すか直す（置き場を変えると、もう片方のノートへ移る。
// 管理者ノートとプロジェクトの管理者ノートは、置き場を選ばない）。
// 書いたあとの置き場のノートが上限を超えて前より増えるなら、保存を押せなくし、何字超えるかを出す（アクションも同じ数え方で断る）。断られたら閉じずに理由を出す
import { useId, useState } from "react"
import type { MessageKey } from "../../../../plugin-api"
import {
  type DialogProps,
  useActions,
  useCoreCatalog,
  useMessages,
  useSettings,
  useUnfinishedText,
} from "../../../../plugin-api/ui"
import { numberText, refusalMessage } from "../../../base"
import { ActionButton, controlClass, Dialog, Field, Form, Problem, TextArea } from "../../../base/ui"
import { NOTE_LINE_ADD, NOTE_LINE_UPDATE } from "../actions"
import type { LineDialogArgs } from "../dialogs"
import { kit } from "../kit"
import { NOTE_LINE, overLimitOf } from "../line"
import { type NoteKind, WORKROOM_KINDS } from "../note"
import { useNoteLimit, useNoteLines } from "./useNoteLines"
import { useNotePages } from "./useNotePages"

const KIND_TITLES = {
  workroom: "Workroom note",
  operations: "Operations note",
  admin: "Administrator's note",
  "project-admin": "Administrator's note",
} as const

export function LineDialog({ args, onClose }: DialogProps<LineDialogArgs>) {
  const form = useId()
  const { lang } = useSettings()
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { perform } = useActions()
  const [refused, setRefused] = useState<MessageKey | null>(null) // 断られたわけ（文か置き場を変えたら消す）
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
  const ready = text.trim() !== "" && over === 0
  const save = () => {
    const trimmed = text.trim()
    const done =
      args.line === undefined
        ? perform(NOTE_LINE_ADD.id, { kind, text: trimmed, ...args.to })
        : perform(NOTE_LINE_UPDATE.id, { line: args.line, text: trimmed, ...(kind !== args.kind ? { kind } : {}) })
    if (!done.ok) {
      setRefused(refusalMessage(catalog, done, kit.message("Could not write the line")))
      return
    }
    settle()
    onClose()
  }
  return (
    <Dialog
      title={t(args.line === undefined ? "Add a line" : "Edit line")}
      width={480}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready}>
            {t("Save")}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready={ready} onSubmit={save}>
        <Field label={t("Text")}>
          {id => (
            <TextArea
              id={id}
              className={controlClass}
              value={text}
              onChange={e => {
                setText(e.currentTarget.value)
                setRefused(null)
              }}
              rows={3}
            />
          )}
        </Field>
        {"workroom" in args.to ? (
          <Field label={t("Note")}>
            {id => (
              <select
                id={id}
                className={controlClass}
                value={kind}
                onChange={e => {
                  setKind(e.currentTarget.value as NoteKind)
                  setRefused(null)
                }}
              >
                {WORKROOM_KINDS.map(k => (
                  <option key={k} value={k}>
                    {t(KIND_TITLES[k])}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}
        {over > 0 ? (
          <Problem>
            {t("Over the limit of the {note} ({limit} characters) by {over}", {
              note: t(KIND_TITLES[kind]),
              limit: numberText(limit, lang),
              over: numberText(over, lang),
            })}
          </Problem>
        ) : refused ? (
          <Problem>{t(refused)}</Problem>
        ) : null}
      </Form>
    </Dialog>
  )
}
