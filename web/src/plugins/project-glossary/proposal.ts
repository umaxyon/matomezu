// 用語提案: AI が 1 回で出した、プロジェクトの用語集の行を足す・直す・外す・使わない言葉を足す頼み。1 レコードが 1 回分で、語を 1 つずつ決め（採用・断る）、
// 決まった結果（outcome）は全部の語が決まるまで持つ。全部決まったらレコードを消し、出したワークルームの AI に結果を 1 回で知らせる（proposal-actions.ts）。
// 用語集の在るプロジェクト情報のブックが完全に消えたら、core が同じ書き込みで消す（boundEntry）。
// プロジェクトの用語集が見えている（On の）間、そのプロジェクトのチケットで作業中の AI に、用語集の在る事と提案の仕方を作業の行で伝える
import { z } from "zod"
import type { SubjectId } from "../../plugin-api"
import {
  type ActionContext,
  type CoreCatalog,
  type ItemPage,
  idInText,
  NO_RECORD,
  type RecordReader,
} from "../../plugin-api"
import { WORKROOM } from "../base"
import { bannedOf, isGlossaryPage, PROJECT_INFO_BACKYARD, PROJECT_SUBJECT, type Term, termsOf } from "./glossary"
import { kit } from "./kit"
import { type Hit, hitsOf, type Known } from "./match"

// 対象の定義の拡張ポイントに、用語集のプラグインの id を頭に付けて書き足す項目:
// - project-of: その種類のレコード record が属するプロジェクト（taskboard の種類 project のレコード）の id（属さなければ undefined）。
//   AI の作業と、用語の道具を使う所のレコードから、プロジェクトの用語集を引くのに使う
declare module "../../core/catalog" {
  interface SubjectExtras {
    "@matomezu/project-glossary:project-of"?(record: unknown): string | undefined
  }
}

// プロジェクトのチケット（taskboard の種類。id で名指す）
export const TICKET_SUBJECT = "@matomezu/taskboard:ticket" satisfies SubjectId

// ワークルーム（base の種類）
export const WORKROOM_SUBJECT = WORKROOM.id

const TERM_VALUE = z.strictObject({
  term: z.string().trim().min(1),
  meaning: z.string().trim(),
  category: z.string().trim(),
})
const WORD_VALUE = z.strictObject({ word: z.string().trim().min(1), instead: z.string().trim() })
// 採用する値: 用語の行か、使わない言葉
export const AdoptedSchema = z.union([TERM_VALUE, WORD_VALUE])
export type Adopted = z.output<typeof AdoptedSchema>

// 決まった結果: 採用（as は利用者が修正した値。提案のままなら無い）か、断った（reason は空でもよい）
const OutcomeSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("adopted"), as: AdoptedSchema.optional() }),
  z.strictObject({ state: z.literal("declined"), reason: z.string() }),
])
type Outcome = z.output<typeof OutcomeSchema>

// 語への相談 1 つ: 利用者が鳥ツールで付けた伝言かマークの id（note）と、送った時の文と画像の写し（伝言は読むと消えるため。マークの文は空）。
// asking は答えを待っている、stopped は利用者が頼むのをやめた、answered は AI が答えた（続けて送った分は、最後の 1 つに answer を持つ）。
// continueIn は、AI が答えに、続きをそこで話すと添えたこと
const ConsultSchema = z.strictObject({
  note: z.string().min(1),
  text: z.string(),
  images: z.array(z.string()).min(1).optional(),
  state: z.enum(["asking", "stopped", "answered"]),
  answer: z.string().optional(),
  continueIn: z.literal("aiUi").optional(),
})
export type Consult = z.output<typeof ConsultSchema>

const ITEM_BASE = {
  id: z.string().min(1),
  reason: z.string(),
  consults: z.array(ConsultSchema).min(1).optional(), // 古い順
  outcome: OutcomeSchema.optional(), // 無ければ確認待ち
}
// 直す・外すは、用語の行の id（row）と出した時の用語（now）を持ち、直すは変える値だけを持つ
const ItemSchema = z.discriminatedUnion("change", [
  z.strictObject({ ...ITEM_BASE, change: z.literal("add"), ...TERM_VALUE.shape }),
  z.strictObject({
    ...ITEM_BASE,
    change: z.literal("edit"),
    row: z.string().min(1),
    now: z.string(),
    ...TERM_VALUE.partial().shape,
  }),
  z.strictObject({ ...ITEM_BASE, change: z.literal("remove"), row: z.string().min(1), now: z.string() }),
  z.strictObject({ ...ITEM_BASE, change: z.literal("ban"), ...WORD_VALUE.shape }),
])
export type ProposalItem = z.output<typeof ItemSchema>

const ProposalSchema = z.strictObject({
  id: z.string().min(1),
  project: z.string().min(1),
  book: z.string().min(1), // 用語集の在るプロジェクト情報のブック
  workroom: z.string().min(1), // 出したワークルーム
  from: z.string(), // 出した時のワークルームの名前
  work: z.string().optional(), // 出した時の今の作業の短い名前（チケットの番号。作業が無ければ無い）
  workName: z.string().optional(), // その作業の名前（チケットの題。作業が無ければ無い）
  at: z.string(),
  items: z.array(ItemSchema).min(1),
})
export type TermProposal = z.output<typeof ProposalSchema>

// 提案 item の語（足す・直した後の用語・外す用語・使わない言葉）
export const wordOf = (item: ProposalItem): string =>
  item.change === "ban"
    ? item.word
    : item.change === "add"
      ? item.term
      : ((item.change === "edit" ? item.term : undefined) ?? item.now)

// 直す提案 item を、今の行 row に重ねた値
export const editedRow = (item: Extract<ProposalItem, { change: "edit" }>, row: Omit<Term, "id">) => ({
  term: item.term ?? row.term,
  meaning: item.meaning ?? row.meaning,
  category: item.category ?? row.category,
})

// 採用すると書かれる値（外す提案と、直す行 row が無いときは undefined）
export function adoptedValue(item: ProposalItem, row: Term | undefined): Adopted | undefined {
  if (item.change === "ban") return { word: item.word, instead: item.instead }
  if (item.change === "add") return { term: item.term, meaning: item.meaning, category: item.category }
  return item.change === "edit" && row ? editedRow(item, row) : undefined
}

// 提案 item の、用語集のページ page と、ほかの確認待ちの語 proposed との字面の当たり
export function itemHits(
  item: ProposalItem,
  page: Readonly<Record<string, unknown>>,
  proposed: Known["proposed"],
): readonly Hit[] {
  const known = { terms: termsOf(page), banned: bannedOf(page), proposed }
  const word = wordOf(item)
  if (item.change === "add") return hitsOf({ word, fresh: true, meaning: item.meaning }, known)
  if (item.change === "ban") return hitsOf({ word, fresh: true, meaning: "" }, known)
  if (item.change === "remove") return hitsOf({ word, fresh: false, meaning: "" }, known)
  const row = known.terms.find(t => t.id === item.row)
  const fresh = item.term !== undefined && item.term !== row?.term
  return hitsOf({ word, fresh, meaning: item.meaning ?? "", row: item.row }, known)
}

export const waiting = (item: ProposalItem): boolean => item.outcome === undefined

// 語 item の、答えを待っている最後の相談（無ければ undefined）
export const askingOf = (item: ProposalItem): Consult | undefined =>
  item.consults?.filter(c => c.state === "asking").at(-1)

// 提案 proposal が相談中か（1 語でも答えを待っていれば、全部の語を決められない）
export const consulting = (proposal: TermProposal): boolean => proposal.items.some(i => askingOf(i) !== undefined)

// 提案 proposal の語 item に伝言を結び付けるアンカーの id（語の id は提案の中でだけ 1 つなので、提案の id を添える）
export const itemAnchor = (proposal: string, item: string): string => `${proposal}:${item}`

// 確認待ちの語（出した古い順。同じ提案の中は並べた順）
export const waitingItems = (
  proposals: readonly TermProposal[],
): readonly { proposal: TermProposal; item: ProposalItem }[] =>
  [...proposals]
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
    .flatMap(proposal => proposal.items.filter(waiting).map(item => ({ proposal, item })))

// 語 item の結果を AI に言う句（決まっていなければ undecided）
function outcomeText(outcome: Outcome | undefined, undecided: string): string {
  if (outcome === undefined) return undecided
  if (outcome.state === "adopted")
    return outcome.as ? `adopted as the user changed it: ${JSON.stringify(outcome.as)}` : "adopted"
  return outcome.reason === "" ? "declined" : `declined: ${JSON.stringify(outcome.reason)}`
}

// 提案 proposal の語ごとの結果を AI に言う行（決まっていない語は undecided と言う）
export const outcomeLines = (proposal: TermProposal, undecided = "not decided"): string =>
  proposal.items.map(i => `- ${i.change} ${JSON.stringify(wordOf(i))}: ${outcomeText(i.outcome, undecided)}`).join("\n")

// 読み口 read から、作業 work（種類と id）のレコードが属するプロジェクトの id（その種類の定義の project-of が答える。答えなければ undefined）
export function projectOfWork(
  catalog: CoreCatalog,
  read: Pick<RecordReader, "record">,
  work: { subject: string; id: string } | undefined,
): string | undefined {
  const projectOf = work && catalog.subjects.get(work.subject)?.[kit.name("project-of")]
  if (!work || !projectOf) return undefined
  const record = read.record(work.subject, work.id)
  return record === NO_RECORD ? undefined : projectOf(record)
}

// 用語集の在る事と提案の仕方を AI に言う 1 行
export const glossaryLine = (project: string, page: Pick<ItemPage, "id">): string =>
  `This project has a project glossary (page ${idInText(page.id)}: the terms to use and the words not to use; read_page with outline lists the terms). When your work needs terms added, changed or removed, propose them all in one go, once your plan is made, with ${kit.name("term-propose")} (project ${idInText(project)}).`

// 参加した AI に添える、ワークルーム workroom の相談中の提案の文（無ければ undefined）
function consultingText(workroom: string, read: RecordReader): string | undefined {
  const lines = read.find(kit.name("term-proposal"), [{ key: "workroom", eq: workroom }]).flatMap(r => {
    const proposal = ProposalSchema.safeParse(r).data
    return (proposal?.items ?? []).flatMap(i => {
      const asking = askingOf(i)
      return proposal && asking
        ? [
            `- proposal ${idInText(proposal.id)}, item ${i.id} (${i.change} ${JSON.stringify(wordOf(i))}), note ${asking.note}: ${JSON.stringify(asking.text)}`,
          ]
        : []
    })
  })
  return lines.length > 0
    ? `The user asks you about terms you proposed and cannot decide them until you answer with ${kit.name("term-answer")}:\n${lines.join("\n")}`
    : undefined
}

export const TERM_PROPOSAL = kit.defineSubject({
  id: "term-proposal",
  title: "Term proposals",
  aiDescription: `Terms an AI proposed in one go for a project's glossary with ${kit.name("term-propose")} (items: add, edit, remove a term, or ban: add a word not to use). The user decides each item (its outcome). When all are decided the record is removed and the AI that proposed them is told the results once. The user may ask the AI that proposed them about an item with a note or a mark to it (its anchor is the proposal's id, a colon and the item's id): the item's consults keep what was asked, and while one is asking, the user cannot decide the proposal until that AI answers with ${kit.name("term-answer")}.`,
  record: ProposalSchema,
  keys: {
    project: { type: "text", of: p => p.project },
    book: { type: "text", of: p => p.book },
    workroom: { type: "text", of: p => p.workroom },
  },
  boundEntry: "book",
  annotations: { anchors: p => p.items.filter(waiting).map(i => itemAnchor(p.id, i.id)) },
  // 語への相談は、提案したワークルームの AI に届ける
  noteRecipient: record => proposalIn(record)?.workroom,
  assetsOf: record => ProposalSchema.parse(record).items.flatMap(i => (i.consults ?? []).flatMap(c => c.images ?? [])),
  aiJoinedWorkroomReads: [kit.name("term-proposal")],
  aiJoinedWorkroom: consultingText,
  refers: p => [{ subject: WORKROOM_SUBJECT, id: p.workroom }],
  aiBrief: p => `${p.from}: ${p.items.map(i => `${i.change} ${wordOf(i)}`).join(", ")}`,
  aiOrder: p => Date.parse(p.at),
  aiWorkLineReads: [TICKET_SUBJECT],
  aiWorkLine: (work, read, library, catalog) => {
    const project = projectOfWork(catalog, read, work)
    if (project === undefined) return undefined
    const page = library.pagesIn(PROJECT_INFO_BACKYARD, { subject: PROJECT_SUBJECT, id: project }).find(isGlossaryPage)
    return page ? glossaryLine(project, page) : undefined
  },
})

export const proposalIn = (record: unknown): TermProposal | undefined => ProposalSchema.safeParse(record).data

// アクションの文脈 ctx で読める、プロジェクト project の用語提案
export const proposalsOf = (ctx: ActionContext, project: string): readonly TermProposal[] =>
  (ctx.find?.(TERM_PROPOSAL.id, [{ key: "project", eq: project }]) ?? []).flatMap(r => {
    const proposal = proposalIn(r)
    return proposal ? [proposal] : []
  })
