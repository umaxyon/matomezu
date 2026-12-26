// 新しく書く伝言のスタンドのタブ（管理者経由・個別指示）と、ワンタッチ操作のボタン。
// ワンタッチ操作は、伝言を付けるレコードの種類が名乗る物（quickActions）を並べる（ページの伝言・名乗らない種類なら無し）。
// 個別指示のボタンは、押せるかを認可で問い（種類が添えた理由 refused があれば押せない）、押せない物はボタンを薄くして理由（refused か、止めた認可ステップの名前か、文言を足すと伝言の上限を超えること）を下に添える（書いている文だけで超えていれば、理由は文のテキストForm の下に出る）。
// 選ぶ物のあるボタンは、押すと下に選ぶ物を並べ、選ぶと行う。行えたら onDone を呼ぶ
import { type Ref, useMemo, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import type { MessageKey } from "../../../core/i18n/i18n"
import { readerOf, sourceOf } from "../../../core/record-source"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { type Allowed, NO_PERMISSION, useActions, useAllowedEach, useCoreCatalog } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import { EmojiText } from "../text/EmojiText"
import { NOTE_DIRECT_TAB_LANDMARK, NOTE_HAND_BY_ADMIN_LANDMARK } from "../usage-tour/press-landmarks"
import { refusalToast } from "../utils/refusal"
import { isRecordOn, NOTE_TABS, type NoteOn, type NoteTab, quickLabelOver, type quickNoteOf } from "."
import { noteTextOver } from "./length"
import form from "./NoteForm.module.css"
import styles from "./NoteStand.module.css"
import { NO_QUICK_ACTIONS, type QuickActions, type QuickPerform } from "./quick-actions"

const NO_READS: readonly string[] = []

// ボタンの文言を足すと伝言の上限を超えるときの理由
const TOO_LONG = kit.message("The note is too long")

// 伝言を付ける所 on のワンタッチ操作（レコードの種類が名乗っていなければ NO_QUICK_ACTIONS）
export function useQuickActions(on: NoteOn): QuickActions {
  const catalog = useCoreCatalog()
  const subject = isRecordOn(on) ? catalog.subjects.get(on.subject) : undefined
  const reads = subject?.quickActionsReads ?? NO_READS
  const record = useMatomezuState(s => (isRecordOn(on) ? s.records[on.subject]?.[on.record] : undefined))
  const tables = useMatomezuState(useShallow(s => reads.map(k => s.records[k])))
  return useMemo(() => {
    if (!subject?.quickActions || record === undefined) return NO_QUICK_ACTIONS
    const source = sourceOf(Object.fromEntries(reads.flatMap((k, i) => (tables[i] ? [[k, tables[i]]] : []))))
    return subject.quickActions(record, readerOf(catalog, source, reads))
  }, [catalog, subject, record, reads, tables])
}

const TAB_LABELS: Record<NoteTab, MessageKey> = {
  admin: kit.message("Through the administrator"),
  direct: kit.message("Direct orders"),
}

// スタンドのタブの並び
export function NoteTabs({ tab, onChange }: { tab: NoteTab; onChange: (tab: NoteTab) => void }) {
  const t = useMessages(kit)
  const toDirect = useLandmarkRef<HTMLButtonElement>(NOTE_DIRECT_TAB_LANDMARK.id)
  return (
    <div className={styles.tabs} role="tablist">
      {NOTE_TABS.map(id => (
        <button
          key={id}
          ref={id === "direct" && tab !== id ? toDirect : undefined}
          type="button"
          role="tab"
          aria-selected={tab === id}
          className={styles.tab}
          onClick={() => onChange(id)}
        >
          {t(TAB_LABELS[id])}
        </button>
      ))}
    </div>
  )
}

// 管理者経由のタブのボタン: 文言を先頭に置いた伝言を送る。文言の長さはボタンごとに違うので、文言を足すと上限を超える物だけを薄くし、理由を下に添える
// （text は書いている文。書いている文だけで超えていれば、理由は文のテキストForm の下に出る）
export function AdminNoteButtons({
  notes,
  text: written,
  noteFor,
  onNote,
}: {
  notes: QuickActions["admin"]
  text: string
  noteFor: (label: string) => ReturnType<typeof quickNoteOf>
  onNote: (note: NonNullable<ReturnType<typeof quickNoteOf>>) => void
}) {
  const t = useMessages(kit)
  const hand = useLandmarkRef<HTMLButtonElement>(NOTE_HAND_BY_ADMIN_LANDMARK.id)
  const buttons = notes.map(({ label, hands }) => {
    const text = t(label)
    return { label, hands, text, note: noteFor(text) }
  })
  const allowed = useAllowedEach(buttons.flatMap(b => (b.note ? [b.note] : [])))
  if (notes.length === 0) return null
  let at = 0
  return (
    <div className={styles.quickGroup}>
      <div className={styles.quick}>
        {buttons.map(({ label, hands, text, note }) => {
          const send = note && allowed[at++]?.ok ? () => onNote(note) : undefined
          return (
            <button
              key={label}
              ref={hands ? hand : undefined}
              type="button"
              className={form.button}
              disabled={!send}
              onClick={send}
            >
              {text}
            </button>
          )
        })}
      </div>
      {buttons
        .filter(b => quickLabelOver(written, b.text))
        .map(b => (
          <QuickReason key={b.label} label={b.label} reason={TOO_LONG} />
        ))}
    </div>
  )
}

// 押せないボタン label の下に添える理由 reason の行
function QuickReason({ label, reason }: { label: MessageKey; reason: MessageKey }) {
  const t = useMessages(kit)
  return (
    <p className={styles.reason}>
      {t("{action}: {reason}", { action: { message: label }, reason: { message: reason } })}
    </p>
  )
}

// 個別指示のタブのボタン: 押すと、伝言を付けるレコード record にアクションを行い、行えたら onDone を呼ぶ
export function QuickPerformButtons({
  buttons,
  record,
  text,
  noteFor,
  onDone,
  handRef,
}: {
  buttons: readonly QuickPerform[]
  record: string
  text: string // 書いている文
  noteFor: ((label: string) => ReturnType<typeof quickNoteOf>) | undefined
  onDone: (note: ReturnType<typeof quickNoteOf> | undefined) => void
  handRef?: Ref<HTMLButtonElement> | undefined // 作業を渡すボタン（hands）に付ける ref
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { performById, showToast } = useActions()
  const [choosing, setChoosing] = useState<string | null>(null)
  const on = { record }
  // 押せるかを、選ぶ物のあるボタンは選ぶ物ごとに問う（どれか 1 つでも行えれば押せる）
  const asks = buttons.flatMap(b =>
    "choose" in b
      ? b.choose.options.map(o => ({ action: b.action, args: o.args, on }))
      : [{ action: b.action, args: b.args, on }],
  )
  const allowed = useAllowedEach(asks)
  const notes = buttons.map(b => noteFor?.(t(b.label)))
  const permitted = useAllowedEach(notes.flatMap(note => (note ? [note] : [])))
  if (buttons.length === 0) return null
  const run = (i: number, action: string, args: unknown) => {
    const note = notes[i]
    const refused = kit.message("The action was refused")
    setChoosing(null)
    const done = performById(action, args, on)
    if (!done.ok) {
      showToast(refusalToast(catalog, done, refused))
      return
    }
    if ("confirmed" in done)
      void done.confirmed.then(d => {
        if (!d.ok) showToast(refusalToast(catalog, d, refused))
      })
    // 同じアクションバルクに伝言も入れるため、操作の確定を待たずに呼ぶ
    onDone(note)
  }
  // 押せないわけ: 種類が添えた理由か、行えない物を止めた認可ステップの名前（無ければ「今は行えません」）。押せれば undefined
  const whyNot = (b: QuickPerform, each: readonly Allowed[]): MessageKey | undefined => {
    if (b.refused !== undefined) return b.refused
    if (each.some(a => a.ok)) return undefined
    const step = each.flatMap(a => (!a.ok && a.permission !== NO_PERMISSION ? [a.permission] : []))[0]
    return (step === undefined ? undefined : catalog.permissions.get(step)?.title) ?? kit.message("Not allowed now")
  }
  let at = 0
  let noteAt = 0
  const checks = buttons.map((b, i) => {
    const n = "choose" in b ? b.choose.options.length : 1
    const each = allowed.slice(at, at + n)
    at += n
    const note = notes[i]
    const canSend = note === undefined || (note && permitted[noteAt++]?.ok)
    const refused = whyNot(b, each)
    // 伝言を送れないわけ。書いている文だけで上限を超えているときの理由は、文のテキストForm の下に出る
    const unsent = canSend
      ? undefined
      : quickLabelOver(text, t(b.label))
        ? TOO_LONG
        : noteTextOver(text) > 0
          ? undefined
          : kit.message("Not allowed now")
    return { each, usable: refused === undefined && canSend, reason: refused ?? unsent }
  })
  return (
    <div className={styles.quickGroup}>
      <div className={styles.quick}>
        {buttons.map((b, i) => {
          const usable = checks[i]?.usable === true
          return (
            <button
              key={b.label}
              ref={b.hands ? handRef : undefined}
              type="button"
              className={form.button}
              disabled={!usable}
              aria-expanded={"choose" in b ? choosing === b.label : undefined}
              onClick={() =>
                "choose" in b ? setChoosing(choosing === b.label ? null : b.label) : run(i, b.action, b.args)
              }
            >
              {t(b.label)}
              {"choose" in b ? " ▾" : ""}
            </button>
          )
        })}
      </div>
      {buttons.map((b, i) => {
        const reason = checks[i]?.reason
        return reason === undefined ? null : <QuickReason key={b.label} label={b.label} reason={reason} />
      })}
      {buttons.map((b, i) =>
        "choose" in b && choosing === b.label ? (
          <fieldset key={b.label} className={styles.choose} aria-label={t(b.choose.title)}>
            <span className={styles.chooseTitle}>{t(b.choose.title)}</span>
            {b.choose.options.map((o, j) => (
              <button
                key={JSON.stringify(o.args)}
                type="button"
                className={form.button}
                disabled={!checks[i]?.usable || !checks[i]?.each[j]?.ok}
                onClick={() => run(i, b.action, o.args)}
              >
                {typeof o.label === "string" ? <EmojiText text={o.label} /> : t(o.label.message)}
              </button>
            ))}
          </fieldset>
        ) : null,
      )}
    </div>
  )
}
