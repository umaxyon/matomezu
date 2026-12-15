// 新しく書く伝言のスタンドのタブ（管理者経由・個別指示）と、ワンタッチ操作のボタン。
// ワンタッチ操作は、伝言を付けるレコードの種類が名乗る物（quickActions）を並べる（ページの伝言・名乗らない種類なら無し）。
// 個別指示のボタンは、押せるかを認可で問い（種類が添えた理由 refused があれば押せない）、押せない物はボタンを薄くして理由（refused か、止めた認可ステップの名前）を下に添える。
// 選ぶ物のあるボタンは、押すと下に選ぶ物を並べ、選ぶと行う。行えたら onDone を呼ぶ
import { useMemo, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import type { MessageKey } from "../../../core/i18n/i18n"
import { readerOf, sourceOf } from "../../../core/record-source"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { type Allowed, NO_PERMISSION, useActions, useAllowedEach, useCoreCatalog } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { EmojiText } from "../text/EmojiText"
import { refusalMessage } from "../utils/refusal"
import { isRecordOn, NOTE_TABS, type NoteOn, type NoteTab, type quickNoteOf } from "."
import form from "./NoteForm.module.css"
import styles from "./NoteStand.module.css"
import { NO_QUICK_ACTIONS, type QuickActions, type QuickPerform } from "./quick-actions"

const NO_READS: readonly string[] = []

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
  return (
    <div className={styles.tabs} role="tablist">
      {NOTE_TABS.map(id => (
        <button
          key={id}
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

// ボタンごとに文言の長さが違うため、本文と合わせて送れるものだけ押せる
export function AdminNoteButtons({
  labels,
  noteFor,
  onNote,
}: {
  labels: readonly MessageKey[]
  noteFor: (label: string) => ReturnType<typeof quickNoteOf>
  onNote: (note: NonNullable<ReturnType<typeof quickNoteOf>>) => void
}) {
  const t = useMessages(kit)
  const buttons = labels.map(label => {
    const text = t(label)
    return { label, text, note: noteFor(text) }
  })
  const allowed = useAllowedEach(buttons.flatMap(b => (b.note ? [b.note] : [])))
  if (labels.length === 0) return null
  let at = 0
  return (
    <div className={styles.quick}>
      {buttons.map(({ label, text, note }) => {
        const send = note && allowed[at++]?.ok ? () => onNote(note) : undefined
        return (
          <button key={label} type="button" className={form.button} disabled={!send} onClick={send}>
            {text}
          </button>
        )
      })}
    </div>
  )
}

// 個別指示のタブのボタン: 押すと、伝言を付けるレコード record にアクションを行い、行えたら onDone を呼ぶ
export function QuickPerformButtons({
  buttons,
  record,
  noteFor,
  onDone,
}: {
  buttons: readonly QuickPerform[]
  record: string
  noteFor: ((label: string) => ReturnType<typeof quickNoteOf>) | undefined
  onDone: () => void
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { perform, runBulk, showToast } = useActions()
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
    // 本文や画像があれば、操作と伝言の両方が通ることを確かめてまとめて行う
    if (note) {
      const done = runBulk([
        { action, args, on, fill: [] },
        { ...note, fill: [] },
      ])
      if (done.ok) onDone()
      else showToast({ kind: "warn", message: refusalMessage(catalog, done, refused) })
      return
    }
    const done = (perform as (id: string, a: unknown, o: unknown) => ReturnType<typeof perform>)(action, args, on)
    if (!done.ok) {
      showToast({ kind: "warn", message: refusalMessage(catalog, done, refused) })
      return
    }
    if ("confirmed" in done)
      void done.confirmed.then(d => {
        if (!d.ok) showToast({ kind: "warn", message: refusalMessage(catalog, d, refused) })
      })
    onDone()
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
  const reasons = buttons.map((b, i) => {
    const n = "choose" in b ? b.choose.options.length : 1
    const each = allowed.slice(at, at + n)
    at += n
    const note = notes[i]
    const canSend = note === undefined || (note && permitted[noteAt++]?.ok)
    return whyNot(b, each) ?? (canSend ? undefined : kit.message("Not allowed now"))
  })
  return (
    <div className={styles.quickGroup}>
      <div className={styles.quick}>
        {buttons.map((b, i) => {
          const usable = reasons[i] === undefined
          return (
            <button
              key={b.label}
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
        const reason = reasons[i]
        return reason === undefined ? null : (
          <p key={b.label} className={styles.reason}>
            {t("{action}: {reason}", { action: { message: b.label }, reason: { message: reason } })}
          </p>
        )
      })}
      {buttons.map((b, i) =>
        "choose" in b && choosing === b.label ? (
          <fieldset key={b.label} className={styles.choose} aria-label={t(b.choose.title)}>
            <span className={styles.chooseTitle}>{t(b.choose.title)}</span>
            {b.choose.options.map(o => (
              <button
                key={JSON.stringify(o.args)}
                type="button"
                className={form.button}
                disabled={reasons[i] !== undefined}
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
