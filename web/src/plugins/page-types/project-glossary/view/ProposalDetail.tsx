// スクリーン「用語提案」の右: 選んだ語のカード。上から、何をどうする提案か、だれから・どの課題、理由、変更（前と後の 2 段の差分。変わらない値は出さない）、今の用語集とほかの確認待ちの語との字面の当たり、「採用する」「修正」「断る」。
// 「修正」で変更の下に入力Form が出て（外す提案には出さない）、「断る」で理由（任意）の入力Form が出る。見せて修正しているか断る理由を書いている間は、提案に編集ロックを掛ける。
// 選んでいない語（shown でない）は、修正か断る入力Form を出していれば隠して描き続け（書きかけを残す）、ほかは描かない
import { type ReactNode, useId, useState } from "react"
import type { MessageKey } from "../../../../plugin-api"
import { useActions, useCoreCatalog, useMessages, useRecords, useUnfinishedText } from "../../../../plugin-api/ui"
import { refusalMessage } from "../../../base"
import {
  ActionButton,
  BirdFaceView,
  EmojiText,
  Field,
  Form,
  Problem,
  TextArea,
  TextAround,
  TextField,
  useRecordEditLock,
} from "../../../base/ui"
import { categoriesOf, NO_CATEGORY, type Term, termsOf } from "../glossary"
import { kit } from "../kit"
import type { Hit, Known } from "../match"
import {
  type Adopted,
  editedRow,
  itemHits,
  type ProposalItem,
  TERM_PROPOSAL,
  type TermProposal,
  waiting,
  wordOf,
} from "../proposal"
import { TERM_ADOPT, TERM_ADOPT_ALL, TERM_DECLINE, unadoptableWord } from "../proposal-actions"
import { CategoryField } from "./CategoryField"
import { changedSpans } from "./diff"
import fields from "./GlossaryView.module.css"
import { ChangedText, MeaningText } from "./MeaningText"
import styles from "./ProposalsScreen.module.css"

export type DetailMode = "read" | "change" | "decline"

const CHANGE_TITLES = {
  add: "change add",
  edit: "change edit",
  remove: "change remove",
  ban: "change ban",
} as const satisfies Record<ProposalItem["change"], string>

const WORKROOM = "@matomezu/base:workroom"

// 提案の種類の札
export function ChangeBadge({ change }: { change: ProposalItem["change"] }) {
  const t = useMessages(kit)
  return (
    <span className={styles.badge} data-change={change}>
      {t(CHANGE_TITLES[change])}
    </span>
  )
}

// 提案を出したワークルームの鳥の顔（ワークルームが消えていれば描かない）
export function SourceFace({ proposal, size }: { proposal: TermProposal; size: number }) {
  const room = useRecords(WORKROOM, { where: [] }).find(r => r.id === proposal.workroom)
  return room ? (
    <BirdFaceView bird={room.bird} {...(room.palette ? { palette: room.palette } : {})} size={size} />
  ) : null
}

// 採用すると書かれる値（外す提案と、直す行 row が無いときは undefined）
function adoptedValue(item: ProposalItem, row: Term | undefined): Adopted | undefined {
  if (item.change === "ban") return { word: item.word, instead: item.instead }
  if (item.change === "add") return { term: item.term, meaning: item.meaning, category: item.category }
  return item.change === "edit" && row ? editedRow(item, row) : undefined
}

// page は用語集のページ（中身が届くまでは undefined）。mode は読んでいるか、修正か断る理由を書いているか
export function ProposalDetail({
  proposal,
  item,
  page,
  others,
  shown,
  allowed,
  mode,
  onMode,
  writing,
}: {
  proposal: TermProposal
  item: ProposalItem
  others: Known["proposed"] // ほかの確認待ちの語
  shown: boolean
  mode: DetailMode
  onMode: (mode: DetailMode) => void
  writing: boolean // 同じ提案に、修正か断る理由を書いている途中の語が在るか（在る間は全部採用を押せない）
  allowed: { adopt: boolean; adoptAll: boolean; decline: boolean } // この語の採用・断るを行えるか（見せていない間は使わない）
  page: Readonly<Record<string, unknown>> | undefined
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { perform, performConfirmed } = useActions()
  const [refused, setRefused] = useState<{ key: MessageKey; word?: string } | null>(null)
  const [sending, setSending] = useState(false)
  useRecordEditLock(TERM_PROPOSAL.id, shown && mode !== "read" ? [proposal.id] : [])
  const terms = page ? termsOf(page) : []
  const rowId = "row" in item ? item.row : undefined
  const row = terms.find(r => r.id === rowId)
  const gone = page !== undefined && rowId !== undefined && row === undefined
  const value = adoptedValue(item, row)
  const at = { proposal: proposal.id, item: item.id }
  const ready = allowed.adopt && page !== undefined && !gone && !sending

  const failed = (done: Parameters<typeof refusalMessage>[1]) =>
    setRefused({ key: refusalMessage(catalog, done, kit.message("Could not write")) })
  const to = (next: DetailMode) => {
    setRefused(null)
    onMode(next)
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
  // 同じ提案の残りの語を全部採用する。断られたら、採用できない語を添えて知らせる
  const adoptAll = async () => {
    setRefused(null)
    setSending(true)
    const done = await performConfirmed(TERM_ADOPT_ALL.id, { proposal: proposal.id })
    setSending(false)
    if (done.ok) return
    const key = refusalMessage(catalog, done, kit.message("Could not write"))
    const word = page ? unadoptableWord(page, proposal) : undefined
    setRefused(word === undefined ? { key } : { key, word })
  }
  const left = proposal.items.filter(waiting).length
  const decline = (reason: string): boolean => {
    const done = perform(TERM_DECLINE.id, { item: item.id, reason }, { record: proposal.id })
    if (!done.ok) failed(done)
    return done.ok
  }
  if (!shown && mode === "read") return null
  const below = (
    <>
      <Hits hits={page ? itemHits(item, page, others) : []} />
      {gone ? <Problem>{t("The term is gone")}</Problem> : null}
      {refused ? (
        <Problem>
          {refused.word === undefined ? (
            t(refused.key)
          ) : (
            <TextAround text={t("{word}: {problem}", { problem: t(refused.key) })} part="word">
              <EmojiText text={refused.word} />
            </TextAround>
          )}
        </Problem>
      ) : null}
    </>
  )
  return (
    <section className={styles.detail} hidden={!shown} aria-label={wordOf(item)}>
      <div className={styles.top}>
        <h3 className={styles.word}>
          <ChangeBadge change={item.change} />
          <span className={styles.text}>
            <EmojiText text={wordOf(item)} />
          </span>
        </h3>
        {left > 1 ? (
          <ActionButton disabled={!allowed.adoptAll || !page || sending || writing} onClick={adoptAll}>
            {t("Adopt all {count}", { count: left })}
          </ActionButton>
        ) : null}
      </div>
      <div className={styles.source}>
        <SourceFace proposal={proposal} size={32} />
        <Named label={t("From whom")} text={proposal.from} />
        {proposal.work ? (
          <Named label={t("For which work")} text={[proposal.work, proposal.workName ?? ""].join(" ").trim()} />
        ) : null}
      </div>
      <div className={styles.content}>
        <Part label={t("Reason")} text={item.reason} />
        <Changes item={item} row={row} />
        {mode === "change" && value ? (
          <ChangeForm
            at={at}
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
            {below}
            {mode === "decline" ? (
              <DeclineForm at={at} ready={allowed.decline} onDecline={decline} onStop={() => to("read")} />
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
                <ActionButton danger disabled={!allowed.decline || sending} onClick={() => to("decline")}>
                  {t("Decline")}
                </ActionButton>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}

// 小さな見出しと、その下の名前
function Named({ label, text }: { label: string; text: string }) {
  return (
    <div className={styles.named}>
      <span className={styles.label}>{label}</span>
      <strong>
        <EmojiText text={text} />
      </strong>
    </div>
  )
}

// 見出しと、その下の文（空の文は出さない）
function Part({ label, text }: { label: string; text: string }) {
  if (text === "") return null
  return (
    <div className={styles.part}>
      <h4 className={styles.label}>{label}</h4>
      <div className={styles.text}>
        <EmojiText text={text} />
      </div>
    </div>
  )
}

// 提案で変わる値（row は今の行。直す・外す提案で、行が無ければ何も出さない）
function Changes({ item, row }: { item: ProposalItem; row: Term | undefined }) {
  const t = useMessages(kit)
  const categoryOf = (category: string) => (category === NO_CATEGORY ? t("No category") : category)
  if (item.change === "ban") return <Part label={t("Instead")} text={item.instead} />
  if (item.change === "add")
    return (
      <>
        <Diff label={t("Meaning")} after={item.meaning} meaning />
        <Diff label={t("Category")} after={categoryOf(item.category)} />
      </>
    )
  if (!row) return null
  if (item.change === "remove") return <Diff label={t("Meaning")} before={row.meaning} meaning />
  const next = editedRow(item, row)
  const changed = (field: string) => t("Changed {field}", { field })
  return (
    <>
      <Diff label={changed(t("Term"))} before={row.term} after={next.term} />
      <Diff label={changed(t("Meaning"))} before={row.meaning} after={next.meaning} meaning />
      <Diff label={changed(t("Category"))} before={categoryOf(row.category)} after={categoryOf(next.category)} />
    </>
  )
}

// 前の文と後の文の 2 段の差分（空の文の段は出さず、同じ文なら何も出さない）。両方在れば、変わった所を濃くする。meaning は用語の意味の文か
function Diff({
  label,
  before = "",
  after = "",
  meaning = false,
}: {
  label: string
  before?: string
  after?: string
  meaning?: boolean
}) {
  if (before === after) return null
  const spans = before === "" || after === "" ? { before: [], after: [] } : changedSpans(before, after)
  const Text = meaning ? MeaningText : ChangedText
  return (
    <div className={styles.part}>
      <h4 className={styles.label}>{label}</h4>
      <div className={styles.diff}>
        {before === "" ? null : (
          <del className={styles.before}>
            <Text text={before} changed={spans.before} />
          </del>
        )}
        {after === "" ? null : (
          <ins className={styles.after}>
            <Text text={after} changed={spans.after} />
          </ins>
        )}
      </div>
    </div>
  )
}

// 字面の当たり（無ければ出さない）
function Hits({ hits }: { hits: readonly Hit[] }) {
  const t = useMessages(kit)
  if (hits.length === 0) return null
  const placeOf = (hit: Hit) => {
    if (hit.in === "proposed") return t("to decide, {from}", { from: hit.from ?? "" })
    if (hit.in === "term") return hit.category ? t("({instead})", { instead: hit.category }) : ""
    return t("({instead})", { instead: t(hit.in === "banned" ? "Not to use" : "In the meaning") })
  }
  return (
    <section className={styles.part}>
      <h4 className={styles.label}>{t("Similar words")}</h4>
      <ul className={styles.hits}>
        {hits.map(hit => (
          <li key={`${hit.in} ${hit.word} ${hit.from ?? ""}`}>
            {hit.how === "same" ? <span className={styles.same}>{t("same")}</span> : null}
            <strong>
              <EmojiText text={hit.word} />
            </strong>
            <MeaningText text={hit.note === "" ? "" : ` — ${hit.note}`} />
            <EmojiText text={placeOf(hit)} />
          </li>
        ))}
      </ul>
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
  const on = { record: { kind: TERM_PROPOSAL.id, id: at.proposal } }
  const saved = banned ? value.instead : value.meaning
  const [word, setWord, settleWord] = useUnfinishedText(
    kit,
    { on, form: `change-word:${at.item}` },
    banned ? value.word : value.term,
  )
  const [text, setText, settleText] = useUnfinishedText(kit, { on, form: `change:${at.item}` }, saved)
  const [category, setCategory, settleCategory] = useUnfinishedText(
    kit,
    { on, form: `change-category:${at.item}` },
    banned ? "" : value.category,
  )
  const settle = () => {
    settleWord()
    settleText()
    settleCategory()
  }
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

// 断る理由の入力Form（onDecline は、断れたかを答える）
function DeclineForm({
  at,
  ready,
  onDecline,
  onStop,
}: {
  at: { proposal: string; item: string }
  ready: boolean
  onDecline: (reason: string) => boolean
  onStop: () => void
}) {
  const t = useMessages(kit)
  const form = useId()
  const on = { record: { kind: TERM_PROPOSAL.id, id: at.proposal } }
  const [reason, setReason, settle] = useUnfinishedText(kit, { on, form: `decline:${at.item}` }, "")
  const decline = () => {
    if (onDecline(reason.trim())) settle()
  }
  return (
    <Form id={form} ready={ready} onSubmit={decline}>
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
        <ActionButton form={form} danger disabled={!ready}>
          {t("Decline")}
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
