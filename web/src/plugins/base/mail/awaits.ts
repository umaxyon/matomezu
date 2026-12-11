// 利用者の答えを待つ郵便: 郵便の種類の定義に、base が拡張ポイントで書き足すメソッド awaitsUser と awaitsUserWithoutMail（と読む種類 awaitsUserReads）。
// 答えを待つ郵便は、郵便箱のほかに、送った AI のワークルームの、参加者リストの行の知らせにも、答えるまで出す（MailNotice）。
// 郵便が消えても答えを待つ物（awaitsUserWithoutMail）も、その知らせに出す。
// unansweredByUser は、利用者がまだ答えていないが、送った AI を待たせない郵便（郵便箱で答えを待つ郵便と並べて上に置くだけで、知らせには出さない）
import type { CoreCatalog } from "../../../core/core-catalog"
import type { RecordReader } from "../../../core/record-source"
import { narrowed } from "../utils/record-readers"
import { inboxOf } from "./inbox"
import type { Mail } from "./mail"

declare module "../../../core/catalog" {
  interface MailExtras {
    // 郵便 mail が、利用者の答え（反映・閉じる・問いに答えるなど）を待っているか。無ければ待たない。
    // read はレコードの読み口で、読めるのは awaitsUserReads に書いた種類だけ（ほかは none と空）
    awaitsUser?(mail: Mail, read: RecordReader): boolean
    // 郵便箱 mailbox に郵便が無いのに、利用者の答えを待っている物（利用者が消したか、郵便箱の上限で消えた郵便の行き先）。
    // read は awaitsUser と同じ読み口
    awaitsUserWithoutMail?(mailbox: readonly Mail[], read: RecordReader): readonly AwaitWithoutMail[]
    // 郵便 mail に、利用者がまだ答えていないか（送った AI は待たせない）。無ければ答えている。read は awaitsUser と同じ読み口
    unansweredByUser?(mail: Mail, read: RecordReader): boolean
    // awaitsUser・awaitsUserWithoutMail・unansweredByUser が読む種類
    awaitsUserReads?: readonly SubjectId[]
  }
}

// 郵便が無いのに利用者の答えを待つ物: id、待たせているワークルーム workroom（その id）と、開く所（ブック book の中のバインダ binder）
export interface AwaitWithoutMail {
  id: string
  workroom: string
  book: string
  binder: string
}

// 機能台帳 catalog で、答えを待つかを決めるのに読む種類（どの種類の awaitsUserReads も合わせた物）
export const awaitsUserReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set(
    [...catalog.mails.values()].flatMap(m =>
      m.awaitsUser || m.awaitsUserWithoutMail || m.unansweredByUser ? (m.awaitsUserReads ?? []) : [],
    ),
  ),
]

// 郵便 m が利用者の答えを待つか。種類には、その awaitsUserReads の種類だけを読ませる
function mailAwaitsUser(catalog: CoreCatalog, read: RecordReader, m: Mail): boolean {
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

// 郵便箱 mailbox に郵便が無いのに、ワークルーム workroom のために利用者の答えを待つ物（種類の並びの順）。種類には、その awaitsUserReads の種類だけを読ませる
export const awaitingWithoutMailFrom = (
  catalog: CoreCatalog,
  read: RecordReader,
  mailbox: readonly Mail[],
  workroom: string,
): readonly AwaitWithoutMail[] =>
  [...catalog.mails.values()].flatMap(def =>
    (def.awaitsUserWithoutMail?.(mailbox, narrowed(read, def.awaitsUserReads ?? [])) ?? []).filter(
      a => a.workroom === workroom,
    ),
  )

// 郵便 m に、利用者がまだ答えていないか（答えを待つ郵便と、送った AI を待たせずにまだ答えていない郵便）
function mailUnanswered(catalog: CoreCatalog, read: RecordReader, m: Mail): boolean {
  const def = catalog.mails.get(m.mail)
  return (
    mailAwaitsUser(catalog, read, m) || (def?.unansweredByUser?.(m, narrowed(read, def.awaitsUserReads ?? [])) ?? false)
  )
}

// 受信トレイの区分 section の行（inboxOf）: 郵便箱 mailbox（届いた順）の、まだ答えていないかは読み口 read で決める
export const inboxRowsOf = (
  catalog: CoreCatalog,
  read: RecordReader,
  mailbox: readonly Mail[],
  section: string,
): readonly Mail[] => inboxOf(catalog, mailbox, section, m => mailUnanswered(catalog, read, m))
