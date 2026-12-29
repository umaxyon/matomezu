// 用語集を書くダイアログ: 用語の行（用語・意味・分類。分類は今ある分類から選ぶか新しく書く。保存で足すか直し、直すときは消すボタンも出す）と、
// 使わない言葉の一覧（語・代わりの案内の行を足す・直す・消して、保存でまとめて書く）。断られたら閉じずに理由を出す。用語集のページが無くなったら閉じる
import { useEffect, useId, useState } from "react"
import { type MessageKey, NO_PAGE } from "../../../plugin-api"
import {
  type DialogProps,
  useCoreCatalog,
  useHoldUnfinished,
  useMessages,
  usePageById,
  usePerform,
  useSettings,
  useUnfinishedText,
} from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import { ActionButton, Dialog, Field, Form, Problem, TextArea, TextField } from "../../base/ui"
import { BANNED_SET, CATEGORY_RENAME, TERM_REMOVE, TERM_SET } from "../actions"
import type { BannedDialogArgs, RenameDialogArgs, TermDialogArgs } from "../dialogs"
import { bannedOf, categoriesOf, termsOf } from "../glossary"
import { kit } from "../kit"
import { CategoryField } from "./CategoryField"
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
  const perform = usePerform()
  const terms = termsOf(page)
  // 直す用語の行。直している間に別の窓が消したら、開いたときの行を見せ続ける（保存と消すは、アクションがもう無いと断る）
  const found = args.term === undefined ? undefined : terms.find(r => r.id === args.term)
  const [opened] = useState(found)
  const editing = found ?? opened
  const on = { page: args.page }
  const row = args.term ?? "new"
  const [term, setTerm, settleTerm] = useUnfinishedText(kit, { on, form: `term-name:${row}` }, editing?.term ?? "")
  const [meaning, setMeaning, settleMeaning] = useUnfinishedText(
    kit,
    { on, form: `term:${row}` },
    editing?.meaning ?? "",
  )
  const [category, setCategory, settleCategory] = useUnfinishedText(
    kit,
    { on, form: `term-category:${row}` },
    editing?.category ?? args.category ?? "",
  )
  const settle = () => {
    settleTerm()
    settleMeaning()
    settleCategory()
  }
  const { refused, write } = useWrite(onClose)
  const ready = term.trim() !== ""
  const save = () =>
    write(
      perform(
        TERM_SET.id,
        { ...(args.term === undefined ? {} : { id: args.term }), term, meaning, category },
        { page: args.page },
      ),
      settle,
    )
  return (
    <Dialog
      title={t(editing ? "Edit term" : "Add a term")}
      width={640}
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
              rows={6}
              value={meaning}
              onChange={e => setMeaning(e.currentTarget.value)}
            />
          )}
        </Field>
        <CategoryField categories={categoriesOf(terms)} value={category} onChange={setCategory} />
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}

export function BannedDialog({ args, onClose }: DialogProps<BannedDialogArgs>) {
  const page = useGlossaryPage(args.page, onClose)
  return page && args.word !== undefined ? (
    <WordForm args={args} page={page} onClose={onClose} />
  ) : page ? (
    <BannedForm args={args} page={page} onClose={onClose} />
  ) : null
}

// 直している一覧の 1 行（key は画面の中だけの印。id は今ある物の id で、足した行には無い）
type BannedRow = { key: number; id?: string; word: string; instead: string }

// 一覧を書きかけ置き場に預ける文字にした物（key は入れない）と、それを一覧に戻した物
const bannedText = (rows: readonly Omit<BannedRow, "key">[]): string =>
  JSON.stringify(rows.map(({ id, word, instead }) => ({ id, word, instead })))
const bannedRows = (text: string): readonly BannedRow[] =>
  (JSON.parse(text) as Omit<BannedRow, "key">[]).map((row, key) => ({ ...row, key }))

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
  const [expected] = useState(() => bannedOf(page))
  const opened = bannedText(expected)
  const [rows, setRows] = useState(() => bannedRows(opened))
  const [next, setNext] = useState(rows.length)
  const settle = useHoldUnfinished(kit, { on: { page: args.page }, form: "banned" }, opened, bannedText(rows), text => {
    const held = bannedRows(text)
    setRows(held)
    setNext(held.length)
  })
  const { refused, write } = useWrite(onClose)
  const ready = rows.every(r => r.word.trim() !== "")
  const change = (key: number, row: Partial<BannedRow>) =>
    setRows(rows.map(r => (r.key === key ? { ...r, ...row } : r)))
  const add = () => {
    setRows([...rows, { key: next, word: "", instead: "" }])
    setNext(next + 1)
  }
  const save = () =>
    write(
      perform(
        BANNED_SET.id,
        {
          expected: [...expected],
          banned: rows.map(r => ({ ...(r.id ? { id: r.id } : {}), word: r.word, instead: r.instead })),
        },
        { page: args.page },
      ),
      settle,
    )
  return (
    <Dialog
      title={t("Edit words not to use")}
      width={560}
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
        {rows.length === 0 ? <p className={styles.empty}>{t("None")}</p> : null}
        {rows.map(r => (
          <div key={r.key} className={styles.bannedRow}>
            <TextField
              aria-label={t("Word")}
              placeholder={t("Word")}
              className={styles.word}
              value={r.word}
              onChange={e => change(r.key, { word: e.currentTarget.value })}
            />
            <TextField
              aria-label={t("Instead")}
              placeholder={t("Instead")}
              className={styles.field}
              value={r.instead}
              onChange={e => change(r.key, { instead: e.currentTarget.value })}
            />
            <button
              type="button"
              className={styles.add}
              title={t("Remove")}
              aria-label={t("Remove")}
              onClick={() => setRows(rows.filter(x => x.key !== r.key))}
            >
              ×
            </button>
          </div>
        ))}
        <button type="button" className={styles.add} onClick={add}>
          ＋ {t("Add a word")}
        </button>
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}

// 分類名を変える。検索で隠れた行も含む件数を示し、対象が変わっていたらやり直してもらう
export function RenameDialog({ args, onClose }: DialogProps<RenameDialogArgs>) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const perform = usePerform()
  const form = useId()
  const page = useGlossaryPage(args.page, onClose)
  const [name, setName, settle] = useUnfinishedText(
    kit,
    { on: { page: args.page }, form: `category-name:${args.category}` },
    args.category,
  )
  const { refused, write } = useWrite(onClose)
  if (!page) return null
  const used = name.trim() !== args.category && categoriesOf(termsOf(page)).includes(name.trim())
  const ready = !!name.trim() && name.trim() !== args.category && !used
  const count = args.ids.length.toLocaleString(lang)
  return (
    <Dialog
      title={t("Rename category")}
      width={500}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready}>
            {t("Rename for {count}", { count })}
          </ActionButton>
        </>
      }
    >
      <Form
        id={form}
        ready={ready}
        onSubmit={() =>
          write(
            perform(CATEGORY_RENAME.id, { category: args.category, ids: args.ids, name }, { page: args.page }),
            settle,
          )
        }
      >
        <p className={styles.rename}>{t("Rename all in {category} ({count})", { category: args.category, count })}</p>
        <Field label={t("New category name")}>
          {id => (
            <TextField id={id} className={styles.field} value={name} onChange={e => setName(e.currentTarget.value)} />
          )}
        </Field>
        {used ? <Problem>{t("Category already exists")}</Problem> : refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}

// 使わない言葉を 1 語だけ直す。保存は最新の一覧の対象行だけ差し替え、一括編集と同じ検査を通す
function WordForm({
  args,
  page,
  onClose,
}: {
  args: BannedDialogArgs
  page: Readonly<Record<string, unknown>>
  onClose: () => void
}) {
  const t = useMessages(kit)
  const perform = usePerform()
  const form = useId()
  const current = bannedOf(page)
  const [original] = useState(() => current.find(r => r.id === args.word))
  const on = { page: args.page }
  const row = args.word ?? "new"
  const [word, setWord, settleWord] = useUnfinishedText(kit, { on, form: `banned-word:${row}` }, original?.word ?? "")
  const [instead, setInstead, settleInstead] = useUnfinishedText(
    kit,
    { on, form: `banned-instead:${row}` },
    original?.instead ?? "",
  )
  const settle = () => {
    settleWord()
    settleInstead()
  }
  const { refused, write } = useWrite(onClose)
  const latest = current.find(r => r.id === args.word)
  const changed =
    args.word !== null && (!latest || latest.word !== original?.word || latest.instead !== original?.instead)
  const ready = !changed && !!word.trim()
  const save = (remove: boolean) => {
    const banned = remove
      ? current.filter(r => r.id !== args.word)
      : original
        ? current.map(r => (r.id === original.id ? { id: r.id, word, instead } : r))
        : [...current, { word, instead }]
    write(perform(BANNED_SET.id, { expected: [...current], banned }, { page: args.page }), settle)
  }
  return (
    <Dialog
      title={t(original ? "Edit word" : "Add a word")}
      width={560}
      onClose={onClose}
      actions={
        <>
          {original && (
            <ActionButton danger disabled={changed} onClick={() => save(true)}>
              {t("Remove")}
            </ActionButton>
          )}
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready}>
            {t("Save")}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready={ready} onSubmit={() => save(false)}>
        <Field label={t("Word")}>
          {id => (
            <TextField id={id} className={styles.field} value={word} onChange={e => setWord(e.currentTarget.value)} />
          )}
        </Field>
        <Field label={t("Instead")}>
          {id => (
            <TextField
              id={id}
              className={styles.field}
              value={instead}
              onChange={e => setInstead(e.currentTarget.value)}
            />
          )}
        </Field>
        {changed ? <Problem>{t("Glossary changed")}</Problem> : refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}
