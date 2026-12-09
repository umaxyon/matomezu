// 受信トレイの区分: 受信トレイの一覧を、郵便の種類か送り手で分けた 1 つ（画面ではタブで切り替える）。base が列挙 inbox-section を宣言し、ほかのプラグインも値を足せる。
// 郵便の種類は、入る区分を定義の inboxSection に値の id で名乗る。名乗らない種類と、名乗った値が機能台帳に無い種類の郵便は、送り手の区分（AI・人）に入る。
// 区分は機能台帳に入った順に並べる。送信箱は郵便を絞る物でないので、区分にしない（郵便箱の画面が区分の後ろに置く）
import { z } from "zod"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import { enumValuesOf } from "../../../core/enum"
import { splitId } from "../../../core/names"
import { warning } from "../../../core/warnings"
import { kit } from "../kit"
import type { Mail, MailSenderKind } from "./mail"

declare module "../../../core/catalog" {
  interface MailExtras {
    // この種類の郵便が入る受信トレイの区分（列挙 inbox-section の値の id）。無ければ送り手の区分
    inboxSection?: string
  }
}

export const INBOX_SECTION = kit.defineEnum({
  id: "inbox-section",
  title: "Inbox section",
  aiDescription:
    "The sections of the user's inbox (shown as tabs of the mailbox): a kind of mail names the section its mail goes in; mail of the other kinds goes in the section of its sender (AI or people).",
  value: z.strictObject({ awaitsUserFirst: z.boolean().optional() }), // 答えを待つ郵便と、まだ答えていない郵便（unansweredByUser）を、ほかの郵便より上に並べるか
})
type InboxSectionData = z.output<typeof INBOX_SECTION.value>

export const INBOX_AI = kit.defineEnumValue({
  id: "inbox-ai",
  enum: INBOX_SECTION.id,
  title: "Sender AI",
  aiDescription: "Mail from AIs, of the kinds that name no section.",
  data: {},
})

export const INBOX_USER = kit.defineEnumValue({
  id: "inbox-user",
  enum: INBOX_SECTION.id,
  title: "Sender people",
  aiDescription: "Mail from people, of the kinds that name no section.",
  data: {},
})

// 送り手の区分
const SENDER_SECTIONS: Readonly<Record<MailSenderKind, string>> = {
  ai: INBOX_AI.id,
  user: INBOX_USER.id,
  matomezu: INBOX_AI.id,
}

// 受信トレイの区分の値の id（機能台帳に入った順）
export const inboxSectionsOf = (catalog: Pick<CoreCatalog, "enums" | "enumValues">): readonly string[] =>
  enumValuesOf(catalog, INBOX_SECTION.id).map(v => v.id)

// 区分 section が、答えを待つ郵便とまだ答えていない郵便を上に並べるか（値の data.awaitsUserFirst。値が機能台帳に無ければ並べない）
export const awaitsUserFirstIn = (catalog: Pick<CoreCatalog, "enums" | "enumValues">, section: string): boolean =>
  enumValuesOf(catalog, INBOX_SECTION.id).some(
    v => v.id === section && (v.data as InboxSectionData).awaitsUserFirst === true,
  )

// 郵便 m が入る区分: 種類が名乗った区分が機能台帳にあればそれ、ほかは送り手の区分
export function inboxSectionOf(
  catalog: Pick<CoreCatalog, "enums" | "enumValues" | "mails">,
  m: Pick<Mail, "mail" | "senderKind">,
): string {
  const named = catalog.mails.get(m.mail)?.inboxSection
  return named !== undefined && inboxSectionsOf(catalog).includes(named) ? named : SENDER_SECTIONS[m.senderKind]
}

// 郵便の種類が名乗った区分が機能台帳に無い（ほかの列挙の値も）: warning にし、その種類の郵便は送り手の区分に入る
export const INBOX_SECTION_CHECK: CatalogCheckDef = catalog => {
  const sections = inboxSectionsOf(catalog)
  return [...catalog.mails.values()]
    .filter(d => d.inboxSection !== undefined && !sections.includes(d.inboxSection))
    .map(d => warning("W036", splitId(d.id).owner ?? "", { mail: d.id, section: d.inboxSection ?? "" }))
}
