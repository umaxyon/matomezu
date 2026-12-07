// 用語集の行を書くダイアログ: 用語の行（用語・意味・分類。分類は今ある分類から選ぶか新しく書く）と、使わない言葉（語・代わりの案内）。
// 保存で足すか直し、直すときは消すボタンも出す。断られたら閉じずに理由を出す。用語集のページが無くなったら閉じる
import { useEffect, useId, useState } from "react"
import { type MessageKey, NO_PAGE } from "../../../../plugin-api"
import {
  type DialogProps,
  useCoreCatalog,
  useMessages,
  usePageById,
  usePerform,
  useUnfinishedText,
} from "../../../../plugin-api/ui"
import { refusalMessage } from "../../../base"
import { ActionButton, Dialog, Field, Form, Problem, TextArea, TextField } from "../../../base/ui"
import { BANNED_REMOVE, BANNED_SET, TERM_REMOVE, TERM_SET } from "../actions"
import type { BannedDialogArgs, TermDialogArgs } from "../dialogs"
import { bannedOf, categoriesOf, termsOf } from "../glossary"
import { kit } from "../kit"
import styles from "./GlossaryView.module.css"

// 用語集のページ page（無ければ undefined。無くなったら onClose で閉じる）
function useGlossaryPage(page: string, onClose: () => void) {
  const found = usePageById(page)
  const gone = found === NO_PAGE
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  return gone ? undefined : (found as unknown as Readonly<Record<string, unknown>>)
}

// 保存・消すを行い、行えれば閉じ、断られたらそのわけを持つ
function useWrite(onClose: () => void) {
  const catalog = useCoreCatalog()
  const [refused, setRefused] = useState<MessageKey | null>(null)
  const write = (done: { ok: true } | ({ ok: false } & Parameters<typeof refusalMessage>[1]), settle?: () => void) => {
    if (!done.ok) {
      setRefused(refusalMessage(catalog, done, kit.message("Could not write")))
      return
    }
    settle?.()
    onClose()
  }
  return { refused, write }
}

export function TermDialog({ args, onClose }: DialogProps<TermDialogArgs>) {
  const page = useGlossaryPage(args.page, onClose)
  return page ? <TermForm args={args} page={page} onClose={onClose} /> : null
}

function TermForm({
  args,
  page,
  onClose,
}: {
  args: TermDialogArgs
  page: Readonly<Record<string, unknown>>
  onClose: () => void
}) {
  const t = useMessages(kit)
  const form = useId()
  const categories = useId()
  const perform = usePerform()
  const terms = termsOf(page)
  const editing = args.term === undefined ? undefined : terms.find(r => r.id === args.term)
  const [term, setTerm] = useState(editing?.term ?? "")
  const [category, setCategory] = useState(editing?.category ?? "")
  const at = { on: { page: args.page }, form: `term:${args.term ?? "new"}` }
  const [meaning, setMeaning, settle] = useUnfinishedText(kit, at, editing?.meaning ?? "")
  const { refused, write } = useWrite(onClose)
  const ready = term.trim() !== ""
  const save = () =>
    write(
      perform(TERM_SET.id, { ...(editing ? { id: editing.id } : {}), term, meaning, category }, { page: args.page }),
      settle,
    )
  return (
    <Dialog
      title={t(editing ? "Edit term" : "Add a term")}
      width={520}
      onClose={onClose}
      actions={
        <>
          {editing ? (
            <ActionButton
              danger
              onClick={() => write(perform(TERM_REMOVE.id, { id: editing.id }, { page: args.page }))}
            >
              {t("Remove")}
            </ActionButton>
          ) : null}
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready}>
            {t("Save")}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready={ready} onSubmit={save}>
        <Field label={t("Term")}>
          {id => (
            <TextField id={id} className={styles.field} value={term} onChange={e => setTerm(e.currentTarget.value)} />
          )}
        </Field>
        <Field label={t("Meaning")}>
          {id => (
            <TextArea
              id={id}
              className={styles.field}
              rows={3}
              value={meaning}
              onChange={e => setMeaning(e.currentTarget.value)}
            />
          )}
        </Field>
        <Field label={t("Category")}>
          {id => (
            <>
              <TextField
                id={id}
                className={styles.field}
                list={categories}
                value={category}
                onChange={e => setCategory(e.currentTarget.value)}
              />
              <datalist id={categories}>
                {categoriesOf(terms).map(c => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}

export function BannedDialog({ args, onClose }: DialogProps<BannedDialogArgs>) {
  const page = useGlossaryPage(args.page, onClose)
  return page ? <BannedForm args={args} page={page} onClose={onClose} /> : null
}

function BannedForm({
  args,
  page,
  onClose,
}: {
  args: BannedDialogArgs
  page: Readonly<Record<string, unknown>>
  onClose: () => void
}) {
  const t = useMessages(kit)
  const form = useId()
  const perform = usePerform()
  const editing = args.banned === undefined ? undefined : bannedOf(page).find(b => b.id === args.banned)
  const [word, setWord] = useState(editing?.word ?? "")
  const at = { on: { page: args.page }, form: `banned:${args.banned ?? "new"}` }
  const [instead, setInstead, settle] = useUnfinishedText(kit, at, editing?.instead ?? "")
  const { refused, write } = useWrite(onClose)
  const ready = word.trim() !== ""
  const save = () =>
    write(
      perform(BANNED_SET.id, { ...(editing ? { id: editing.id } : {}), word, instead }, { page: args.page }),
      settle,
    )
  return (
    <Dialog
      title={t(editing ? "Edit word not to use" : "Add a word not to use")}
      width={520}
      onClose={onClose}
      actions={
        <>
          {editing ? (
            <ActionButton
              danger
              onClick={() => write(perform(BANNED_REMOVE.id, { id: editing.id }, { page: args.page }))}
            >
              {t("Remove")}
            </ActionButton>
          ) : null}
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready}>
            {t("Save")}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready={ready} onSubmit={save}>
        <Field label={t("Word")}>
          {id => (
            <TextField id={id} className={styles.field} value={word} onChange={e => setWord(e.currentTarget.value)} />
          )}
        </Field>
        <Field label={t("Instead")}>
          {id => (
            <TextArea
              id={id}
              className={styles.field}
              rows={2}
              value={instead}
              onChange={e => setInstead(e.currentTarget.value)}
            />
          )}
        </Field>
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}
