// スクリーン「用語提案」の右: 選んだ語の値（意味・分類か代わり）・理由・今の行（直す・外すとき）・出した時の字面の当たりと、「採用する」「修正」「断る」。
// 「修正」で値の所だけが入力Form になり（外す提案には出さない）、「断る」で理由（任意）の入力Form が出る。修正している間は、提案に編集ロックを掛ける
import { type ReactNode, useId, useState } from "react"
import type { MessageKey } from "../../../../plugin-api"
import { useActions, useCoreCatalog, useMessages, useUnfinishedText } from "../../../../plugin-api/ui"
import { refusalMessage } from "../../../base"
import { ActionButton, EmojiText, Field, Form, Problem, TextArea, TextField, useRecordEditLock } from "../../../base/ui"
import { categoriesOf, NO_CATEGORY, type Term, termsOf } from "../glossary"
import { kit } from "../kit"
import type { Hit } from "../match"
import { type Adopted, editedRow, type ProposalItem, TERM_PROPOSAL, type TermProposal, wordOf } from "../proposal"
import { TERM_ADOPT, TERM_DECLINE } from "../proposal-actions"
import { CategoryField } from "./CategoryField"
import fields from "./GlossaryView.module.css"
import styles from "./ProposalsScreen.module.css"

export const CHANGE_TITLES = {
  add: "change add",
  edit: "change edit",
  remove: "change remove",
  ban: "change ban",
} as const satisfies Record<ProposalItem["change"], string>

// 出したワークルームの名前と、その時の作業を言う関数
export function useSource(): (proposal: TermProposal) => string {
  const t = useMessages(kit)
  return ({ from, work }) => (work ? t("{from}, {work}", { from, work }) : from)
}

// 採用すると書かれる値（外す提案と、直す行 row が無いときは undefined）
function adoptedValue(item: ProposalItem, row: Term | undefined): Adopted | undefined {
  if (item.change === "ban") return { word: item.word, instead: item.instead }
  if (item.change === "add") return { term: item.term, meaning: item.meaning, category: item.category }
  return item.change === "edit" && row ? editedRow(item, row) : undefined
}

// page は用語集のページ（中身が届くまでは undefined）
export function ProposalDetail({
  proposal,
  item,
  page,
}: {
  proposal: TermProposal
  item: ProposalItem
  page: Readonly<Record<string, unknown>> | undefined
}) {
  const t = useMessages(kit)
  const source = useSource()
  const catalog = useCoreCatalog()
  const { perform, performConfirmed } = useActions()
  const [mode, setMode] = useState<"read" | "change" | "decline">("read")
  const [refused, setRefused] = useState<MessageKey | null>(null)
  const [sending, setSending] = useState(false)
  useRecordEditLock(TERM_PROPOSAL.id, mode === "change" ? [proposal.id] : [])
  const terms = page ? termsOf(page) : []
  const rowId = "row" in item ? item.row : undefined
  const row = terms.find(r => r.id === rowId)
  const gone = page !== undefined && rowId !== undefined && row === undefined
  const value = adoptedValue(item, row)
  const ready = page !== undefined && !gone && !sending

  const failed = (done: Parameters<typeof refusalMessage>[1]) =>
    setRefused(refusalMessage(catalog, done, kit.message("Could not write")))
  const to = (next: typeof mode) => {
    setRefused(null)
    setMode(next)
  }
  // 採用して、書けたかを答える（as は修正した値）
  const adopt = async (as?: Adopted): Promise<boolean> => {
    setRefused(null)
    setSending(true)
    const done = await performConfirmed(TERM_ADOPT.id, {
      proposal: proposal.id,
      item: item.id,
      ...(as ? { as } : {}),
    })
    setSending(false)
    if (!done.ok) failed(done)
    return done.ok
  }
  const decline = (reason: string) => {
    const done = perform(TERM_DECLINE.id, { item: item.id, reason }, { record: proposal.id })
    if (!done.ok) failed(done)
  }
  const below = (
    <>
      <Line label={t("Reason")} text={item.reason} />
      {row ? (
        <section className={styles.part}>
          <h4 className={styles.heading}>{t("In the glossary")}</h4>
          <Line label={t("Term")} text={row.term} />
          <Line label={t("Meaning")} text={row.meaning} />
          <Line label={t("Category")} text={row.category === NO_CATEGORY ? t("No category") : row.category} />
        </section>
      ) : null}
      <Hits hits={item.hits} more={item.more} />
      {gone ? <Problem>{t("The term is gone")}</Problem> : null}
      {refused ? <Problem>{t(refused)}</Problem> : null}
    </>
  )
  return (
    <section className={styles.detail} aria-label={wordOf(item)}>
      <h3 className={styles.word}>
        <span className={styles.change}>{t(CHANGE_TITLES[item.change])}</span>
        <EmojiText text={wordOf(item)} />
        <span className={styles.source}>
          <EmojiText text={t("from {from}", { from: source(proposal) })} />
        </span>
      </h3>
      {mode === "change" && value ? (
        <ChangeForm
          at={{ proposal: proposal.id, item: item.id }}
          value={value}
          categories={categoriesOf(terms)}
          ready={ready}
          onAdopt={adopt}
          onStop={() => to("read")}
        >
          {below}
        </ChangeForm>
      ) : (
        <>
          {value ? <Value value={value} /> : null}
          {below}
          {mode === "decline" ? (
            <DeclineForm onDecline={decline} onStop={() => to("read")} />
          ) : (
            <div className={styles.buttons}>
              <ActionButton primary disabled={!ready} onClick={() => adopt()}>
                {t("Adopt")}
              </ActionButton>
              {item.change === "remove" ? null : (
                <ActionButton disabled={!ready} onClick={() => to("change")}>
                  {t("Change")}
                </ActionButton>
              )}
              <ActionButton danger disabled={sending} onClick={() => to("decline")}>
                {t("Decline")}
              </ActionButton>
            </div>
          )}
        </>
      )}
    </section>
  )
}

// 「名前: 文」の 1 行（空の文は出さない）
function Line({ label, text }: { label: string; text: string }) {
  if (text === "") return null
  return (
    <p className={styles.line}>
      <span className={styles.label}>{label}</span>
      <span className={styles.text}>
        <EmojiText text={text} />
      </span>
    </p>
  )
}

function Value({ value }: { value: Adopted }) {
  const t = useMessages(kit)
  if ("word" in value) return <Line label={t("Instead")} text={value.instead} />
  return (
    <>
      <Line label={t("Meaning")} text={value.meaning} />
      <Line label={t("Category")} text={value.category === NO_CATEGORY ? t("No category") : value.category} />
    </>
  )
}

// 字面の当たり（無ければ出さない）
function Hits({ hits, more }: { hits: readonly Hit[]; more: number }) {
  const t = useMessages(kit)
  if (hits.length === 0) return null
  const placeOf = (hit: Hit) => {
    if (hit.in === "proposed") return t("to decide, {from}", { from: hit.from ?? "" })
    if (hit.in === "term") return hit.category ? t("({instead})", { instead: hit.category }) : ""
    return t("({instead})", { instead: t(hit.in === "banned" ? "Not to use" : "In the meaning") })
  }
  return (
    <section className={styles.part}>
      <h4 className={styles.heading}>{t("Similar words")}</h4>
      <ul className={styles.hits}>
        {hits.map(hit => (
          <li key={`${hit.in} ${hit.word} ${hit.from ?? ""}`}>
            {hit.how === "same" ? <span className={styles.same}>{t("same")}</span> : null}
            <strong>
              <EmojiText text={hit.word} />
            </strong>
            <EmojiText text={`${hit.note === "" ? "" : ` — ${hit.note}`}${placeOf(hit)}`} />
          </li>
        ))}
      </ul>
      {more > 0 ? <p className={styles.source}>{t("{count} more", { count: more })}</p> : null}
    </section>
  )
}

// 修正の入力Form（children は、入力Form とボタンの間に見せる物）。値が提案のままなら、修正した値を渡さずに採用する
function ChangeForm({
  at,
  value,
  categories,
  ready,
  onAdopt,
  onStop,
  children,
}: {
  at: { proposal: string; item: string }
  value: Adopted
  categories: readonly string[]
  ready: boolean
  onAdopt: (as?: Adopted) => Promise<boolean>
  onStop: () => void
  children: ReactNode
}) {
  const t = useMessages(kit)
  const form = useId()
  const banned = "word" in value
  const [word, setWord] = useState(banned ? value.word : value.term)
  const [category, setCategory] = useState(banned ? "" : value.category)
  const on = { record: { kind: TERM_PROPOSAL.id, id: at.proposal } }
  const saved = banned ? value.instead : value.meaning
  const [text, setText, settle] = useUnfinishedText(kit, { on, form: `change:${at.item}` }, saved)
  const filled = ready && word.trim() !== ""
  const adopt = async () => {
    const as: Adopted = banned
      ? { word: word.trim(), instead: text.trim() }
      : { term: word.trim(), meaning: text.trim(), category: category.trim() }
    if (await onAdopt(JSON.stringify(as) === JSON.stringify(value) ? undefined : as)) settle()
  }
  return (
    <Form id={form} ready={filled} onSubmit={adopt}>
      <Field label={t(banned ? "Word" : "Term")}>
        {id => (
          <TextField id={id} className={fields.field} value={word} onChange={e => setWord(e.currentTarget.value)} />
        )}
      </Field>
      <Field label={t(banned ? "Instead" : "Meaning")}>
        {id => (
          <TextArea
            id={id}
            className={fields.field}
            rows={5}
            value={text}
            onChange={e => setText(e.currentTarget.value)}
          />
        )}
      </Field>
      {banned ? null : <CategoryField categories={categories} value={category} onChange={setCategory} />}
      <div>{children}</div>
      <div className={styles.buttons}>
        <ActionButton form={form} primary disabled={!filled}>
          {t("Adopt")}
        </ActionButton>
        <ActionButton
          onClick={() => {
            settle()
            onStop()
          }}
        >
          {t("Stop changing")}
        </ActionButton>
      </div>
    </Form>
  )
}

function DeclineForm({ onDecline, onStop }: { onDecline: (reason: string) => void; onStop: () => void }) {
  const t = useMessages(kit)
  const form = useId()
  const [reason, setReason] = useState("")
  return (
    <Form id={form} ready onSubmit={() => onDecline(reason.trim())}>
      <Field label={t("Reason (optional)")}>
        {id => (
          <TextField
            id={id}
            autoFocus
            className={fields.field}
            value={reason}
            onChange={e => setReason(e.currentTarget.value)}
          />
        )}
      </Field>
      <div className={styles.buttons}>
        <ActionButton form={form} danger>
          {t("Decline")}
        </ActionButton>
        <ActionButton onClick={onStop}>{t("Stop changing")}</ActionButton>
      </div>
    </Form>
  )
}
