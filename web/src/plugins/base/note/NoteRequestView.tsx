// 依頼アクションを添えた伝言のスタンドの、見出し（アクションの題）と、利用者が選べる引数の選ぶ箱（伝言を付けるレコードの種類が noteRequests で名乗る物）。
// 1 つ選ぶ引数は選ぶ箱、いくつも選ぶ引数は押すと下に印の付く一覧を開くボタン。どれも初めは「おまかせ」（引数に入れない）。
// 付けた伝言では、選んだ引数を読むだけの行で出す
import { useMemo, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import type { ActionId } from "../../../core/catalog"
import { readerOf, sourceOf } from "../../../core/record-source"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { useCoreCatalog } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { isRecordOn, type NoteOn } from "."
import styles from "./NoteStand.module.css"
import type { NoteRequest, NoteRequestChoice, NoteRequestOffer, NoteRequestOption } from "./request"

const NO_READS: readonly string[] = []
const NO_CHOICES: readonly NoteRequestChoice[] = []

// 伝言を付ける所 on で、依頼アクション action の利用者が選べる引数（種類が名乗っていなければ空）
function useRequestChoices(on: NoteOn, action: string): readonly NoteRequestChoice[] {
  const catalog = useCoreCatalog()
  const subject = isRecordOn(on) ? catalog.subjects.get(on.subject) : undefined
  const reads = subject?.noteRequestsReads ?? NO_READS
  const record = useMatomezuState(s => (isRecordOn(on) ? s.records[on.subject]?.[on.record] : undefined))
  const tables = useMatomezuState(useShallow(s => reads.map(k => s.records[k])))
  return useMemo(() => {
    if (!subject?.noteRequests || record === undefined) return NO_CHOICES
    const source = sourceOf(Object.fromEntries(reads.flatMap((k, i) => (tables[i] ? [[k, tables[i]]] : []))))
    const offers: readonly NoteRequestOffer[] = subject.noteRequests(record, readerOf(catalog, source, reads))
    return offers.find(o => o.action === action)?.choices ?? NO_CHOICES
  }, [catalog, subject, record, reads, tables, action])
}

// 依頼アクションの題（スタンドの見出し）
export function NoteRequestTitle({ request }: { request: NoteRequest }) {
  const t = useMessages(kit)
  const def = useCoreCatalog().actions.get(request.action as ActionId)
  return <p className={styles.requestTitle}>{def ? t(def.title) : request.action}</p>
}

// 新しく書く伝言の、利用者が選べる引数の選ぶ箱。選び直すと onChange に新しい依頼アクションを渡す（おまかせに戻すと、その引数を外す）
export function NoteRequestChoices({
  on,
  request,
  onChange,
}: {
  on: NoteOn
  request: NoteRequest
  onChange: (next: NoteRequest) => void
}) {
  const choices = useRequestChoices(on, request.action)
  const set = (arg: string, value: string | readonly string[] | undefined) => {
    const { [arg]: _, ...rest } = request.args
    onChange({ ...request, args: value === undefined ? rest : { ...rest, [arg]: value } })
  }
  if (choices.length === 0) return null
  return (
    <div className={styles.requestChoices}>
      {choices.map(c =>
        c.pick === "one" ? (
          <OneChoice key={c.arg} choice={c} value={request.args[c.arg]} onChange={v => set(c.arg, v)} />
        ) : (
          <ManyChoice key={c.arg} choice={c} value={request.args[c.arg]} onChange={v => set(c.arg, v)} />
        ),
      )}
    </div>
  )
}

function useOptionLabel() {
  const t = useMessages(kit)
  return (o: NoteRequestOption) => (typeof o.label === "string" ? o.label : t(o.label.message))
}

function OneChoice({
  choice,
  value,
  onChange,
}: {
  choice: NoteRequestChoice
  value: unknown
  onChange: (value: string | undefined) => void
}) {
  const t = useMessages(kit)
  const label = useOptionLabel()
  const id = `note-request-${choice.arg}`
  return (
    <label className={styles.requestChoice} htmlFor={id}>
      <span>{t(choice.label)}</span>
      <select
        id={id}
        value={typeof value === "string" ? value : ""}
        onChange={e => onChange(e.target.value === "" ? undefined : e.target.value)}
      >
        <option value="">{t("Up to AI")}</option>
        {choice.options.map(o => (
          <option key={o.value} value={o.value}>
            {label(o)}
          </option>
        ))}
      </select>
    </label>
  )
}

function ManyChoice({
  choice,
  value,
  onChange,
}: {
  choice: NoteRequestChoice
  value: unknown
  onChange: (value: readonly string[] | undefined) => void
}) {
  const t = useMessages(kit)
  const label = useOptionLabel()
  const [open, setOpen] = useState(false)
  const chosen = Array.isArray(value) ? (value as readonly string[]) : []
  const names = choice.options.filter(o => chosen.includes(o.value)).map(label)
  const toggle = (v: string) => {
    const next = chosen.includes(v) ? chosen.filter(x => x !== v) : [...chosen, v]
    onChange(next.length === 0 ? undefined : next)
  }
  return (
    <div className={styles.requestChoice}>
      <span>{t(choice.label)}</span>
      <div className={styles.requestMany}>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {names.length === 0 ? t("Up to AI") : names.join(", ")} ▾
        </button>
        {open && (
          <fieldset aria-label={t(choice.label)}>
            {choice.options.map(o => (
              <label key={o.value}>
                <input type="checkbox" checked={chosen.includes(o.value)} onChange={() => toggle(o.value)} />
                {label(o)}
              </label>
            ))}
          </fieldset>
        )}
      </div>
    </div>
  )
}

// 付けた伝言の、選んだ引数を読むだけの行（選んだ物だけ。値はレコードの種類が名乗る選べる値の名前で出し、無くなった値は値のまま出す）
export function NoteRequestChosen({ on, request }: { on: NoteOn; request: NoteRequest }) {
  const t = useMessages(kit)
  const label = useOptionLabel()
  const choices = useRequestChoices(on, request.action)
  const name = (c: NoteRequestChoice, v: string) => {
    const o = c.options.find(x => x.value === v)
    return o ? label(o) : v
  }
  const lines = choices.flatMap(c => {
    const v = request.args[c.arg]
    const values = typeof v === "string" ? [v] : Array.isArray(v) ? (v as string[]) : []
    return values.length === 0 ? [] : [{ arg: c.arg, label: c.label, text: values.map(x => name(c, x)).join(", ") }]
  })
  if (lines.length === 0) return null
  return (
    <dl className={styles.requestChosen}>
      {lines.map(l => (
        <div key={l.arg}>
          <dt>{t(l.label)}</dt>
          <dd>{l.text}</dd>
        </div>
      ))}
    </dl>
  )
}
