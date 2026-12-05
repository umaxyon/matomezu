// 利用者の答えを待つ郵便: 郵便の種類の定義に、base が拡張ポイントで書き足すメソッド awaitsUser（と読む種類 awaitsUserReads）。
// 答えを待つ郵便は、郵便箱のほかに、送った AI のワークルームの、参加者リストの行の知らせにも出す（MailNotice。出す物は shownInNotice）
import type { CoreCatalog } from "../../../core/core-catalog"
import type { RecordReader } from "../../../core/record-source"
import { narrowed } from "../participant/activity"
import { inboxOf } from "./inbox"
import type { Mail } from "./mail"

declare module "../../../core/catalog" {
  interface MailExtras {
    // 郵便 mail が、利用者の答え（反映・閉じる・問いに答えるなど）を待っているか。無ければ待たない。
    // read はレコードの読み口で、読めるのは awaitsUserReads に書いた種類だけ（ほかは none と空）
    awaitsUser?(mail: Mail, read: RecordReader): boolean
    // awaitsUser が読む種類
    awaitsUserReads?: readonly string[]
  }
}

// 機能台帳 catalog で、答えを待つかを決めるのに読む種類（どの種類の awaitsUserReads も合わせた物）
export const awaitsUserReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([...catalog.mails.values()].flatMap(m => (m.awaitsUser ? (m.awaitsUserReads ?? []) : []))),
]

// 郵便 m が利用者の答えを待つか。種類には、その awaitsUserReads の種類だけを読ませる
export function mailAwaitsUser(catalog: CoreCatalog, read: RecordReader, m: Mail): boolean {
  const def = catalog.mails.get(m.mail)
  return def?.awaitsUser?.(m, narrowed(read, def.awaitsUserReads ?? [])) ?? false
}

// 郵便 mails のうち、ワークルーム workroom から送られ、利用者の答えを待つ物（並びの順のまま）
export const awaitingMailsFrom = (
  catalog: CoreCatalog,
  read: RecordReader,
  mails: readonly Mail[],
  workroom: string,
): readonly Mail[] => mails.filter(m => m.sender?.workroom === workroom && mailAwaitsUser(catalog, read, m))

// 受信トレイの区分 section の行（inboxOf）: 郵便箱 mailbox（届いた順）の、答えを待つかは読み口 read で決める
export const inboxRowsOf = (
  catalog: CoreCatalog,
  read: RecordReader,
  mailbox: readonly Mail[],
  section: string,
): readonly Mail[] => inboxOf(catalog, mailbox, section, m => mailAwaitsUser(catalog, read, m))

// 知らせに出す、答えを待つ郵便 mail か: 知らせの吹き出しで答えるボタンのある種類（answersInNotice）は答えるまで出し、
// ほかの種類（クエスチョン郵便のように行き先で答える物）は、行き先を見るまで出す
export const shownInNotice = (mail: Mail, answersInNotice: (kind: string) => boolean): boolean =>
  answersInNotice(mail.mail) || !mail.visitedAt
