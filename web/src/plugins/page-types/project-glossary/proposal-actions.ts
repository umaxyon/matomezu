// 用語提案のアクション: 出す term-propose（ワークルームの AI だけ。書庫が対象）、採用 term-adopt と、残りの語の全部の採用 term-adopt-all（利用者だけ。用語集のページも書くので書庫が対象）、
// 断る term-decline（利用者だけ）、取り下げ term-withdraw（出したワークルームの AI だけ）、利用者がプロジェクトの用語提案を開いた事を記す term-proposals-opened（利用者の画面だけ）。
// 最後の語が決まった書き込みで、レコードを消し、出したワークルームの AI に全部の結果を 1 通で知らせる（ワークルームが無いか、AI が居なければ送らない）。
// 出すたびに用語提案郵便を 1 通足し、レコードを消す書き込みで、その郵便の様子を決まった・取り下げにする（mailEnded）。
// 採用は提案を消し、元に戻しても提案は戻らないので、画面の履歴に入れない
import { z } from "zod"
import {
  type ActionContext,
  type Declined,
  idInText,
  idRef,
  NO_RECORD,
  NO_WORKROOM,
  workroomOfActor,
} from "../../../plugin-api"
import {
  MAIL,
  MAIL_SENDER_SUBJECTS,
  type Mail,
  mailAdded,
  mailNumbered,
  parsedRecord,
  WORKROOM,
  workroomIn,
} from "../../base"
import { bannedOf, glossaryIn, MEANING_FORM, termsOf } from "./glossary"
import { kit } from "./kit"
import { plainWord } from "./match"
import {
  type Adopted,
  AdoptedSchema,
  consulting,
  editedRow,
  itemHits,
  outcomeLines,
  type ProposalItem,
  proposalIn,
  proposalsOf,
  TERM_PROPOSAL,
  type TermProposal,
  TICKET_SUBJECT,
  WORKROOM_SUBJECT,
  waiting,
  waitingItems,
  wordOf,
} from "./proposal"
import {
  MAIL_WORDS_MAX,
  TERM_PROPOSAL_MAIL,
  type TermProposalMailProps,
  type TermProposalMailStateValue,
  termProposalMailOf,
  unopenedMailsOf,
} from "./proposal-mail"
import { bannedWritten, termRemoved, termWritten } from "./rows"

// 1 回に出せる語の数
const ITEMS_MAX = 50
// 1 語ごとに AI に答える字面の当たりの数の上限（残りは数だけ）
export const HITS_MAX = 20

const TERM = z.string().trim().min(1)
const TEXT = z.string().trim()
const REASON = z.string().trim().min(1).describe("Why, in one short line for the user")
const NOW = TERM.describe("The term as it is in the glossary")

export const PROPOSED = z.discriminatedUnion("change", [
  z.strictObject({
    change: z.literal("add"),
    term: TERM,
    meaning: TERM.describe(MEANING_FORM),
    category: TEXT.optional(),
    reason: REASON,
  }),
  z.strictObject({
    change: z.literal("edit"),
    now: NOW,
    term: TERM.optional(),
    meaning: TEXT.optional().describe(MEANING_FORM),
    category: TEXT.optional(),
    reason: REASON,
  }),
  z.strictObject({ change: z.literal("remove"), now: NOW, reason: REASON }),
  z.strictObject({
    change: z.literal("ban"),
    word: TERM,
    instead: TEXT.optional().describe("What to say instead"),
    reason: REASON,
  }),
])
export type Proposed = z.output<typeof PROPOSED>

type Glossary = Extract<ReturnType<typeof glossaryIn>, object>

// 出す語 p を、用語集 glossary の行に結んだ提案の 1 語。全く同じ語が在れば断る（全角・半角などの違いは、字面の当たりで見せる）
export function itemOf(p: Proposed, id: string, glossary: Glossary): ProposalItem | Declined {
  const terms = termsOf(glossary.page)
  if (p.change === "add")
    return terms.some(t => t.term === p.term)
      ? { declined: `the glossary already has the term ${p.term}: to change it, propose edit with now ${p.term}` }
      : { ...p, id, category: p.category ?? "" }
  if (p.change === "ban")
    return bannedOf(glossary.page).some(b => b.word === p.word)
      ? { declined: `${p.word} is already in the words not to use: leave it out` }
      : { ...p, id, instead: p.instead ?? "" }
  const row = terms.find(t => t.term === p.now)
  if (!row) return { declined: `the glossary has no term ${p.now}: give now as it is in the glossary` }
  if (p.change === "remove") return { ...p, id, row: row.id }
  const next = { term: p.term ?? row.term, meaning: p.meaning ?? row.meaning, category: p.category ?? row.category }
  if (next.term === row.term && next.meaning === row.meaning && next.category === row.category)
    return { declined: `the proposal for ${p.now} changes nothing: give another term, meaning or category` }
  return { ...p, id, row: row.id }
}

// 出す語 p が触る語（足す・直した後の用語と使わない言葉は照らす形の語、直す・外す行は今の用語）。1 回の中で重なれば断る
export const touched = (p: Proposed): string[] => [
  ...(p.change === "ban" ? [`word ${plainWord(p.word)}`] : []),
  ...(p.change === "add" || (p.change === "edit" && p.term !== undefined && p.term !== p.now)
    ? [`term ${plainWord(p.term ?? "")}`]
    : []),
  ...(p.change === "edit" || p.change === "remove" ? [`row ${p.now}`] : []),
]

// 出したワークルームの今の作業の名前（label はチケットの番号、name は題。作業が無い・チケットでない・名前を答えなければ undefined）
function workNameIn(ctx: ActionContext, work: { subject: string; id: string } | undefined) {
  const { record, find } = ctx
  if (work?.subject !== TICKET_SUBJECT || !record || !find) return undefined
  const found = record(TICKET_SUBJECT, work.id)
  return found === undefined || found === "none"
    ? undefined
    : ctx.catalog.subjects.get(TICKET_SUBJECT)?.workRecordName?.(found, { record, find })
}

export const TERM_PROPOSE = kit.defineAction({
  id: "term-propose",
  title: "propose glossary terms",
  aiDescription: `Propose changes to the project glossary of a project (project: its id): add a term, edit or remove one (now: the term as it is in the glossary; edit gives only what changes), or ban (add a word the project does not use). Do not propose each time you think of one: once your plan is made, gather the terms and propose them all in one go (up to ${ITEMS_MAX}). Write meaning and reason short, in the language of the project. The user adopts, changes or declines each one, and you are told all the results once, when the last one is decided: go on with your work meanwhile. Returns the proposal's id and, for each item in order, its id and hits: the terms, words not to use and other proposals not decided yet that are the same, are in it (contains) or have it in them (within), and the words not to use in its meaning (in meaning), with more, how many hits were left out. Look at the hits: when a term that is already there will do, take yours back with ${kit.name("term-withdraw")}. Refused when you are not in a workroom, when the project does not use a glossary, when the glossary has no term now, when a term to add or a word to ban is already there as it is (to change a term, propose edit), and when two items are for the same term.`,
  target: "library",
  history: false,
  permissionScope: () => ({ books: [], creates: [] }),
  readsSubjects: catalog => [
    ...new Set([
      TERM_PROPOSAL.id,
      ...MAIL_SENDER_SUBJECTS,
      ...[TICKET_SUBJECT, ...(catalog.subjects.get(TICKET_SUBJECT)?.workRecordNameReads ?? [])].filter(s =>
        catalog.subjects.has(s),
      ),
    ]),
  ],
  writes: [TERM_PROPOSAL.id, MAIL.id],
  args: z.strictObject({
    project: idRef(z.string().min(1)),
    items: z.array(PROPOSED).min(1).max(ITEMS_MAX),
  }),
  run: (library, args, ctx) => {
    const workroom = workroomOfActor(ctx.actor)
    const room =
      workroom === NO_WORKROOM ? NO_RECORD : workroomIn({ record: ctx.record ?? (() => NO_RECORD) }, workroom)
    if (room === NO_RECORD) return { declined: "only an AI in a workroom proposes terms" }
    const glossary = glossaryIn(library, args.project)
    if (!glossary) return { declined: `the project ${idInText(args.project)} does not use a project glossary` }
    const keys = args.items.flatMap(touched)
    const twice = keys.find((k, i) => keys.indexOf(k) !== i)
    if (twice !== undefined) return { declined: `two items are for the same ${twice}` }
    const before = waitingItems(proposalsOf(ctx, args.project))
    const proposed = before.map(w => ({ word: wordOf(w.item), from: w.proposal.from }))
    const items: ProposalItem[] = []
    for (const [i, p] of args.items.entries()) {
      const item = itemOf(p, String(i + 1), glossary)
      if ("declined" in item) return item
      items.push(item)
    }
    const hitsAnswer = (item: ProposalItem) => {
      const hits = itemHits(item, glossary.page, proposed)
      return { id: item.id, hits: hits.slice(0, HITS_MAX), more: Math.max(0, hits.length - HITS_MAX) }
    }
    const work = workNameIn(ctx, room.work)
    const proposal: TermProposal = {
      id: ctx.newId(),
      project: args.project,
      book: glossary.book,
      workroom: room.id,
      from: room.name,
      ...(work ? { work: work.label, workName: work.name } : {}),
      at: ctx.now,
      items,
    }
    const mail = mailAdded(mailNumbered(ctx), {
      mail: TERM_PROPOSAL_MAIL.id,
      from: room.name,
      sentAt: ctx.now,
      props: {
        project: args.project,
        proposal: proposal.id,
        state: "not-opened",
        count: items.length,
        words: items.slice(0, MAIL_WORDS_MAX).map(wordOf),
      } satisfies TermProposalMailProps,
    })
    if ("declined" in mail) return mail
    return {
      next: library,
      others: [
        { subject: TERM_PROPOSAL.id, id: proposal.id, record: proposal },
        { subject: MAIL.id, id: mail.next.id, record: mail.next },
      ],
      result: { proposal: proposal.id, items: items.map(hitsAnswer) },
    }
  },
})

// 確認待ちの語 item に結果 outcome を付けた提案 next と、全部決まったか done
function settled(proposal: TermProposal, item: string, outcome: NonNullable<ProposalItem["outcome"]>) {
  const items = proposal.items.map(i => (i.id === item ? { ...i, outcome } : i))
  const next: TermProposal = { ...proposal, items }
  return { next, done: !items.some(waiting) }
}

// 提案 proposal を消す書き込みで書く、その用語提案郵便の様子: 残った語（決まった語）が無ければ取り下げ、あれば決まった。郵便がもう無ければ書かない。
// 郵便は、書庫が対象のアクションは readsSubjects で、提案が対象のアクションは reads で読む
function mailEnded(ctx: ActionContext, proposal: TermProposal) {
  const state: TermProposalMailStateValue = proposal.items.length > 0 ? "decided" : "withdrawn"
  const mails = (ctx.find?.(MAIL.id, []) ?? Object.values(ctx.records?.[MAIL.id] ?? {})) as readonly Mail[]
  return mails.flatMap(m => {
    const p = m.mail === TERM_PROPOSAL_MAIL.id ? termProposalMailOf(m.props) : undefined
    return p?.proposal === proposal.id
      ? [{ subject: MAIL.id, id: m.id, record: { ...m, props: { ...p, state } satisfies TermProposalMailProps } }]
      : []
  })
}

// 全部決まった提案 proposal を出したワークルーム（そのレコード room。無ければ送らない）の AI に、結果を知らせる 1 通
function resultsTo(room: unknown, proposal: TermProposal) {
  const found = parsedRecord(WORKROOM, room)
  return found !== NO_RECORD
    ? [
        {
          to: { workroom: found.name },
          text: `The user decided all the terms you proposed for the project glossary:\n${outcomeLines(proposal)}\nUse the terms as adopted.`,
          noRecipient: "skip" as const,
        },
      ]
    : []
}

// 相談中の提案を決めようとしたときの断り
const CONSULTING: Declined = {
  declined:
    "the user asked the AI that proposed the terms about them: they are decided after it answers or the user stops asking",
  message: kit.message("Waiting for the AI's answer"),
}

const GONE = (item: string): Declined => ({
  declined: `the item ${item} is not waiting to be decided`,
  message: kit.message("The proposal is gone"),
})

export const waitingItemIn = (proposal: TermProposal | undefined, item: string): ProposalItem | undefined =>
  proposal?.items.find(i => i.id === item && waiting(i))

// 提案の語 item を、用語集のページ page に書いたページ。as は利用者が修正した値（無ければ提案のまま）
function adoptedPage(page: Glossary["page"], item: ProposalItem, as: Adopted | undefined, newId: () => string) {
  if (item.change === "remove")
    return as ? { declined: "a removal is adopted as it is: leave as out" } : termRemoved(page, item.row)
  if (item.change === "ban") {
    const value = as ?? { word: item.word, instead: item.instead }
    if (!("word" in value)) return { declined: "as is a word not to use: give word and instead" }
    return bannedWritten(page, [...bannedOf(page), value], newId)
  }
  if (as && !("term" in as)) return { declined: "as is a term: give term, meaning and category" }
  if (item.change === "add") {
    const { term, meaning, category } = as ?? item
    return termWritten(page, { term, meaning, category }, newId)
  }
  const row = termsOf(page).find(t => t.id === item.row)
  const value = as ?? editedRow(item, row ?? { term: item.now, meaning: "", category: "" })
  return termWritten(page, { ...value, id: item.row }, newId)
}

// 提案 proposal の確認待ちの語を、並んだ順に全部、用語集のページ page に書いたページ。1 語でも書けなければ、その語 item と断りのわけ
function allAdoptedPage(
  page: Glossary["page"],
  proposal: TermProposal,
  newId: () => string,
): { page: Glossary["page"] } | { item: ProposalItem; refused: Declined } {
  let now = page
  for (const item of proposal.items.filter(waiting)) {
    const written = adoptedPage(now, item, undefined, newId)
    if ("declined" in written) return { item, refused: written }
    now = written.page
  }
  return { page: now }
}

// 提案 proposal の確認待ちの語を全部採用するとき、用語集のページ page に書けない初めの語（全部書ければ undefined）
export function unadoptableWord(page: Readonly<Record<string, unknown>>, proposal: TermProposal): string | undefined {
  let made = 0 // 書かずに捨てるページなので、id は数で足りる
  const tried = allAdoptedPage(page as Glossary["page"], proposal, () => `tried-${made++}`)
  return "refused" in tried ? wordOf(tried.item) : undefined
}

// ITEM は提案の中の語の id
export const ITEM = z.string().min(1)

export const TERM_ADOPT = kit.defineAction({
  id: "term-adopt",
  title: "adopt proposed term",
  aiDescription:
    "Adopt an item of a term proposal (only the user): the glossary is written in the same write, with as when the user changed it.",
  target: "library",
  userOnly: true,
  history: false,
  permissionScope: "unknown",
  readsSubjects: () => [TERM_PROPOSAL.id, WORKROOM_SUBJECT, MAIL.id],
  writes: [TERM_PROPOSAL.id, MAIL.id],
  args: z.strictObject({ proposal: idRef(z.string().min(1)), item: ITEM, as: AdoptedSchema.optional() }),
  run: (library, args, ctx) => {
    const proposal = proposalIn(ctx.record?.(TERM_PROPOSAL.id, args.proposal))
    const item = waitingItemIn(proposal, args.item)
    if (!proposal || !item) return GONE(args.item)
    if (consulting(proposal)) return CONSULTING
    const glossary = glossaryIn(library, proposal.project)
    if (!glossary) return { declined: "the project does not use a project glossary" }
    const written = adoptedPage(glossary.page, item, args.as, ctx.newId)
    if ("declined" in written) return written
    const { next, done } = settled(proposal, item.id, { state: "adopted", ...(args.as ? { as: args.as } : {}) })
    return {
      next: {
        folders: library.folders,
        pages: { ...library.pages, [glossary.page.id]: written.page as (typeof library.pages)[string] },
      },
      others: [
        { subject: TERM_PROPOSAL.id, id: next.id, record: done ? ("removed" as const) : next },
        ...(done ? mailEnded(ctx, next) : []),
      ],
      ...(done ? { payloads: resultsTo(ctx.record?.(WORKROOM_SUBJECT, next.workroom), next) } : {}),
      result: {},
    }
  },
})

export const TERM_ADOPT_ALL = kit.defineAction({
  id: "term-adopt-all",
  title: "adopt all proposed terms",
  aiDescription:
    "Adopt all the items of a term proposal that are not decided yet, as they are (only the user): all or none, the glossary is written in the same write.",
  target: "library",
  userOnly: true,
  history: false,
  permissionScope: "unknown",
  readsSubjects: () => [TERM_PROPOSAL.id, WORKROOM_SUBJECT, MAIL.id],
  writes: [TERM_PROPOSAL.id, MAIL.id],
  args: z.strictObject({ proposal: idRef(z.string().min(1)) }),
  run: (library, args, ctx) => {
    const proposal = proposalIn(ctx.record?.(TERM_PROPOSAL.id, args.proposal))
    if (!proposal)
      return { declined: "the proposal is not there to be decided", message: kit.message("The proposal is gone") }
    if (consulting(proposal)) return CONSULTING
    const glossary = glossaryIn(library, proposal.project)
    if (!glossary) return { declined: "the project does not use a project glossary" }
    const written = allAdoptedPage(glossary.page, proposal, ctx.newId)
    if ("refused" in written)
      return { ...written.refused, declined: `${wordOf(written.item)}: ${written.refused.declined}` }
    const items = proposal.items.map(i => (waiting(i) ? { ...i, outcome: { state: "adopted" as const } } : i))
    return {
      next: {
        folders: library.folders,
        pages: { ...library.pages, [glossary.page.id]: written.page as (typeof library.pages)[string] },
      },
      others: [{ subject: TERM_PROPOSAL.id, id: proposal.id, record: "removed" as const }, ...mailEnded(ctx, proposal)],
      payloads: resultsTo(ctx.record?.(WORKROOM_SUBJECT, proposal.workroom), { ...proposal, items }),
      result: {},
    }
  },
})

export const TERM_DECLINE = kit.defineAction({
  id: "term-decline",
  title: "decline proposed term",
  aiDescription: "Decline an item of a term proposal (only the user), with a reason or an empty one.",
  target: TERM_PROPOSAL.id,
  userOnly: true,
  reads: () => [{ subject: MAIL.id, where: [] }],
  writes: [MAIL.id],
  args: z.strictObject({ item: ITEM, reason: TEXT }),
  run: (now, args, ctx) => {
    if (now === "none" || !waitingItemIn(now, args.item)) return GONE(args.item)
    if (consulting(now)) return CONSULTING
    const { next, done } = settled(now, args.item, { state: "declined", reason: args.reason })
    if (!done) return { next, result: {} }
    return {
      next: "removed" as const,
      others: mailEnded(ctx, next),
      payloads: resultsTo(ctx.record?.(WORKROOM_SUBJECT, now.workroom), next),
      result: {},
    }
  },
})

export const TERM_WITHDRAW = kit.defineAction({
  id: "term-withdraw",
  title: "withdraw proposed terms",
  aiDescription: `Take back terms your workroom proposed (on.record: the proposal's id) that the user has not decided yet: items are the ids of the items, all of those not decided when left out. When none is left to decide, the proposal is removed and results tells what the user decided of the others (you are not told again). Refused when your workroom did not propose them, when an item is decided already, and while the user is changing one of them.`,
  target: TERM_PROPOSAL.id,
  reads: () => [{ subject: MAIL.id, where: [] }],
  writes: [MAIL.id],
  args: z.strictObject({ items: z.array(ITEM).min(1).optional() }),
  run: (now, args, ctx): WithdrawDone | Declined => {
    if (now === "none") return { declined: "name the proposal with on.record" }
    if (workroomOfActor(ctx.actor) !== now.workroom)
      return { declined: "only the workroom that proposed the terms takes them back" }
    if (now.items.some(i => i.consults))
      return {
        declined: `the user asked you about these terms, so the user decides them: say with ${kit.name("term-answer")} why a term is better left out`,
      }
    const taken = new Set(args.items ?? now.items.filter(waiting).map(i => i.id))
    const wrong = [...taken].find(id => !waitingItemIn(now, id))
    if (wrong !== undefined) return GONE(wrong)
    const next: TermProposal = { ...now, items: now.items.filter(i => !taken.has(i.id)) }
    if (next.items.some(waiting)) return { next, result: {} }
    return {
      next: "removed",
      others: mailEnded(ctx, next),
      result: next.items.length > 0 ? { results: outcomeLines(next) } : {},
    }
  },
})
type WithdrawDone = {
  next: TermProposal | "removed"
  others?: ReturnType<typeof mailEnded>
  result: { results?: string }
}

export const TERM_PROPOSALS_OPENED = kit.defineAction({
  id: "term-proposals-opened",
  title: "mark term proposals opened",
  aiDescription:
    "Done by the user's screen when it shows the term proposals of a project (project: its id; only the user): the term proposal mail of that project that was not opened is being answered.",
  target: "library",
  userOnly: true,
  history: false,
  permissionScope: () => ({ books: [], creates: [] }),
  readsSubjects: () => [MAIL.id],
  writes: [MAIL.id],
  args: z.strictObject({ project: idRef(z.string().min(1)) }),
  run: (library, args, ctx) => ({
    next: library,
    others: unopenedMailsOf((ctx.find?.(MAIL.id, []) ?? []) as readonly Mail[], args.project).map(
      ({ mail, props }) => ({
        subject: MAIL.id,
        id: mail.id,
        record: { ...mail, props: { ...props, state: "answering" } satisfies TermProposalMailProps },
      }),
    ),
    result: {},
  }),
})
