// 受信トレイ（郵便箱の画面で、届いた郵便を並べる一覧）の純粋な計算: 区分（inbox-section.ts）の行の並び、未読の数、↑↓で移した先の行、全選択
import type { CoreCatalog } from "../../../core/core-catalog"
import { NO_STATE } from "../../../core/def/plugin-state"
import { awaitsUserFirstIn, INBOX_AI, inboxSectionOf, inboxSectionsOf } from "./inbox-section"
import type { Mail } from "./mail"

// 未読の数を数える送り手（設定 mailbox-unread の値）: AI と人の合計（all）か、どちらかだけ。送り手 matomezu（待ち催促）は AI のタブに入るので、AI に数える
export type UnreadOf = "all" | "ai" | "user"

type SectionCatalog = Pick<CoreCatalog, "enums" | "enumValues" | "mails">

// 郵便箱の画面のタブ: 受信トレイの区分（値の id）か、送信箱（利用者が人へ書いたレター）
export type MailboxTab = { section: string } | { outbox: true }
export const OUTBOX_LETTER_TAB: MailboxTab = { outbox: true }
export const isOutboxTab = (tab: MailboxTab): tab is { outbox: true } => "outbox" in tab
export const FIRST_TAB: MailboxTab = { section: INBOX_AI.id } // 値が無いときのタブ

// 区分のタブが見せる区分: 区分 section が機能台帳に無ければ、値が無いときの区分（AI）
export const shownSection = (catalog: Pick<CoreCatalog, "enums" | "enumValues">, section: string): string =>
  inboxSectionsOf(catalog).includes(section) ? section : INBOX_AI.id

// 郵便箱 mailbox（届いた順）のうち、区分 section に入る郵便を新しい順に。答えを待つ郵便を上に並べる区分（awaitsUserFirst）では、
// 利用者がまだ答えていない郵便（unanswered。答えを待つ郵便と、送った AI を待たせずにまだ答えていない郵便）を上、ほかを下に分け、それぞれの中を新しい順に
export function inboxOf(
  catalog: SectionCatalog,
  mailbox: readonly Mail[],
  section: string,
  unanswered: (m: Mail) => boolean,
): readonly Mail[] {
  const rows = mailbox.filter(m => inboxSectionOf(catalog, m) === section).reverse()
  if (!awaitsUserFirstIn(catalog, section)) return rows
  const waiting = new Set(rows.filter(unanswered))
  return [...waiting, ...rows.filter(m => !waiting.has(m))]
}

// 郵便箱 mailbox の、まだ見ていない郵便のうち、区分 section に入る物の数
export const unreadInSection = (catalog: SectionCatalog, mailbox: readonly Mail[], section: string): number =>
  mailbox.filter(m => !m.seenAt && inboxSectionOf(catalog, m) === section).length

// 郵便箱 mailbox の、まだ見ていない郵便のうち、送り手が of の物の数
export const unreadOf = (mailbox: readonly Mail[], of: UnreadOf): number =>
  mailbox.filter(
    m => !m.seenAt && (of === "all" || m.senderKind === of || (of === "ai" && m.senderKind === "matomezu")),
  ).length

type Picked = string | typeof NO_STATE

// 並び rows の中で、選んでいる行 picked（選んでいなければ、並びに無い郵便でも NO_STATE と同じ）から to の向きに 1 つ移した行の id
// （選んでいなければ、下なら先頭・上なら末尾。端では動かない。行が無ければ NO_STATE）
export function pickMoved(rows: readonly Pick<Mail, "id">[], picked: Picked, to: "up" | "down"): Picked {
  const at = picked === NO_STATE ? -1 : rows.findIndex(m => m.id === picked)
  const next =
    at < 0
      ? to === "down"
        ? 0
        : rows.length - 1
      : Math.min(rows.length - 1, Math.max(0, at + (to === "down" ? 1 : -1)))
  return rows[next]?.id ?? NO_STATE
}

export const INBOX_ROWS = 30 // 受信トレイに一度に出す行の数

// 出している範囲: from は最初の行の番号。revealed は、郵便 id を見せるために移した範囲なら、その郵便と、移す前の最初の行の番号
export interface InboxShown {
  from: number
  revealed?: { id: string; before: number }
}
export const FIRST_SHOWN: InboxShown = { from: 0 }

// count 通の並びで出す範囲の最初の行の番号（INBOX_ROWS の倍数）: 今の範囲 from のまま。行が減って範囲が空になれば、最後の範囲
export function inboxFrom(count: number, from: number): number {
  const last = Math.max(0, count - 1)
  return Math.min(from, last - (last % INBOX_ROWS))
}

// 並び rows の郵便 id を見せる範囲の最初の行の番号: 今の範囲 from の中か、並びに無ければ from のまま。範囲の外なら、その郵便を含む範囲
export function inboxFromShowing(rows: readonly Pick<Mail, "id">[], id: string, from: number): number {
  const at = rows.findIndex(m => m.id === id)
  if (at < 0 || (at >= from && at < from + INBOX_ROWS)) return from
  return at - (at % INBOX_ROWS)
}

// 並び rows の郵便 id を見せる範囲（移す前の範囲を覚える）
export const shownRevealing = (rows: readonly Pick<Mail, "id">[], id: string, shown: InboxShown): InboxShown => ({
  from: inboxFromShowing(rows, id, inboxFrom(rows.length, shown.from)),
  revealed: { id, before: shown.from },
})

// 郵便 id を見せる前の範囲に戻す。そのあとほかの範囲に移していれば、今のまま
export const shownBefore = (id: string, shown: InboxShown): InboxShown =>
  shown.revealed?.id === id ? { from: shown.revealed.before } : shown

// 全選択の見え方: 範囲のチェックできる郵便 ids を、チェックした郵便 checked が全部含むか（all）、一部だけか（some）、どれも含まないか（none）。ids が空なら none
export type CheckAllState = "all" | "some" | "none"
export function checkAllState(ids: readonly string[], checked: ReadonlySet<string>): CheckAllState {
  const count = ids.filter(id => checked.has(id)).length
  return count === 0 ? "none" : count === ids.length ? "all" : "some"
}

// 全選択を押したあとのチェック: 全部チェックしていれば全部外し、ほかは ids を全部チェックする
export const checkAllToggled = (ids: readonly string[], checked: ReadonlySet<string>): ReadonlySet<string> =>
  new Set(checkAllState(ids, checked) === "all" ? [] : ids)

// チェックした郵便 checked から、出している行 rows に無い物を外す。外す物が無ければ、渡した checked をそのまま返す（描く途中で比べるため）
export function checkedOnRows(rows: readonly Pick<Mail, "id">[], checked: ReadonlySet<string>): ReadonlySet<string> {
  const kept = rows.filter(m => checked.has(m.id))
  return kept.length === checked.size ? checked : new Set(kept.map(m => m.id))
}
