// 用語提案郵便: term-propose が、用語提案 1 回分ごとに 1 通足す。行き先は持たず、種類のボタン（view/TermProposalMailActions.tsx）がそのプロジェクトのスクリーン「用語提案」を開く。アクションは乗らない。
// 様子（state）は郵便に持つ: 届いた時は未開封、スクリーン「用語提案」がそのプロジェクトを見せたら回答中（term-proposals-opened）、
// その提案の語が全部決まったら決まった（decided）、どの語も決めずに全部取り下げたら取り下げ（withdrawn）。決まり・取り下げは、提案を消すアクションが同じ書き込みで書く。
// 未開封・回答中のまま提案が無いのは、仕組みが提案を消した時（用語集を Off にした・プロジェクト情報のブックが消えた）で、行の印は提案が消えたと出す（termProposalMailState）

import { z } from "zod"
import type { RecordReader } from "../../../plugin-api"
import { kit } from "./kit"
import { proposalIn, TERM_PROPOSAL } from "./proposal"

// 郵便に並べる語の数の上限
export const MAIL_WORDS_MAX = 10

// 受信トレイの区分「質問」（base の列挙の値。id で名指す）
const INBOX_QUESTION = "@matomezu/base:inbox-question"

// 郵便に持つ様子: 未開封・回答中・決まった・取り下げ
const TermProposalMailStateSchema = z.enum(["not-opened", "answering", "decided", "withdrawn"])
export type TermProposalMailStateValue = z.output<typeof TermProposalMailStateSchema>

const PROPS = z.strictObject({
  project: z.string().min(1), // 提案を受けたプロジェクトの id（開くスクリーン「用語提案」に渡す）
  proposal: z.string().min(1), // 用語提案のレコードの id
  state: TermProposalMailStateSchema,
  count: z.number().int().min(1), // 出した語の数
  words: z.array(z.string()).max(MAIL_WORDS_MAX),
})
export type TermProposalMailProps = z.output<typeof PROPS>

// 郵便の props を、この種類の形で読む（形が合わなければ undefined）
export const termProposalMailOf = (props: unknown): TermProposalMailProps | undefined => PROPS.safeParse(props).data

// 行の印の様子: 郵便の様子か、提案が消えた（gone）
export type TermProposalMailState = TermProposalMailStateValue | "gone"

// 郵便 p の行の印の様子。proposalThere は、提案のレコードが在るか
export const termProposalMailState = (p: TermProposalMailProps, proposalThere: boolean): TermProposalMailState =>
  (p.state === "not-opened" || p.state === "answering") && !proposalThere ? "gone" : p.state

// 郵便箱 mails のうち、プロジェクト project の、まだ未開封の用語提案郵便とその中身
export const unopenedMailsOf = <M extends { mail: string; props: unknown }>(
  mails: readonly M[],
  project: string,
): readonly { mail: M; props: TermProposalMailProps }[] =>
  mails.flatMap(m => {
    const p = m.mail === TERM_PROPOSAL_MAIL_ID ? termProposalMailOf(m.props) : undefined
    return p?.project === project && p.state === "not-opened" ? [{ mail: m, props: p }] : []
  })

const TERM_PROPOSAL_MAIL_ID = kit.name("term-proposal-mail")

export const TERM_PROPOSAL_MAIL = kit.defineMail({
  id: "term-proposal-mail",
  title: "Term proposals",
  aiDescription: `A term proposal mail: it comes to the user by itself each time ${kit.name("term-propose")} proposes terms. You do not send it.`,
  props: PROPS,
  inboxSection: INBOX_QUESTION,
  aiBrief: (p: TermProposalMailProps) => `${p.count} terms proposed`,
  shown: {
    title: (p: TermProposalMailProps, t) => t(kit.message("Term proposals: {count}"), { count: p.count }),
    body: (p: TermProposalMailProps) => `${p.words.join("\n\n")}${p.count > p.words.length ? "\n\n…" : ""}`,
  },
  // 利用者がまだ決めていない間は、受信トレイで上に並べる。提案した AI は待たせない（用語提案は、AI が答えを待たずに作業を続ける仕組み）
  awaitsUserReads: [TERM_PROPOSAL.id],
  unansweredByUser: (mail, read: RecordReader) => {
    const p = termProposalMailOf(mail.props)
    if (!p) return false
    const state = termProposalMailState(p, proposalIn(read.record(TERM_PROPOSAL.id, p.proposal)) !== undefined)
    return state === "not-opened" || state === "answering"
  },
})
