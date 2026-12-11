// 用語提案の相談: 利用者が、確認待ちの語に、提案したワークルーム宛ての伝言かマークを付けたら、同じ書き込みでその語に相談を足す（送ったアノテーションを見るフォローステップ）。
// 答えを待つ間は、提案のどの語も決められない（proposal-actions.ts）。提案した AI が term-answer で答える（要れば語を差し替える）か、利用者が term-consult-stop でやめると、決められる形に戻る。
// 相談の伝言・マークが、AI が読む前に利用者の手で消えたら（送り先を変えたのも）、その相談を外す（待たなくなったアノテーションを見るフォローステップ）
import { z } from "zod"
import type { AnnotationId } from "../../../plugin-api"
import {
  type Annotation,
  type AwaitingEndedFollowStepDef,
  type CoreCatalog,
  idRef,
  isAI,
  isUser,
  type SentFollowStepDef,
  workroomOfActor,
} from "../../../plugin-api"
import { glossaryIn } from "./glossary"
import { kit } from "./kit"
import {
  askingOf,
  type Consult,
  consulting,
  itemAnchor,
  itemHits,
  type ProposalItem,
  proposalIn,
  proposalsOf,
  TERM_PROPOSAL,
  type TermProposal,
  waiting,
  waitingItems,
  wordOf,
} from "./proposal"
import { HITS_MAX, ITEM, itemOf, PROPOSED, type Proposed, touched, waitingItemIn } from "./proposal-actions"

// 伝言の中身のうち、写す所（マークには無い）
export const NoteCopy = z.object({ text: z.string().default(""), images: z.array(z.string()).min(1).optional() })

// 語 item に相談 consult を足した語（答えを待っている同じ伝言なら置き換える）
function asked(item: ProposalItem, consult: Consult): ProposalItem {
  const before = (item.consults ?? []).filter(c => c.state !== "asking" || c.note !== consult.note)
  return { ...item, consults: [...before, consult] }
}

// 相談になるアノテーションの種類（伝言とマーク）
const ASKS: readonly string[] = ["@matomezu/base:note", "@matomezu/base:mark"] satisfies readonly AnnotationId[]

export const FOLLOW_CONSULT: SentFollowStepDef = {
  watches: { sentAnnotations: true },
  writes: [TERM_PROPOSAL.id],
  reads: change =>
    "record" in change.on && change.on.subject === TERM_PROPOSAL.id
      ? [{ subject: TERM_PROPOSAL.id, id: change.on.record }]
      : [],
  follow: (change, ctx) => {
    if (!ASKS.includes(change.annotation.annotation)) return {}
    if (!isUser(change.by) || !("record" in change.on) || change.on.subject !== TERM_PROPOSAL.id) return {}
    const proposal = proposalIn(ctx.record(TERM_PROPOSAL.id, change.on.record))
    if (!proposal || proposal.workroom !== change.workroom) return {}
    const { text, images } = NoteCopy.parse(change.annotation.props)
    const consult: Consult = { note: change.annotation.id, text, ...(images ? { images } : {}), state: "asking" }
    const anchors: readonly unknown[] = change.annotation.anchors
    const items = proposal.items.map(i =>
      waiting(i) && anchors.includes(itemAnchor(proposal.id, i.id)) ? asked(i, consult) : i,
    )
    return { records: [{ subject: TERM_PROPOSAL.id, id: proposal.id, record: { ...proposal, items } }] }
  },
}

// アノテーション a が、まだワークルーム workroom に送られているか（読まれて待たなくなった物。送り先を変えた物なら false）
function stillTo(catalog: CoreCatalog, a: Annotation, workroom: string): boolean {
  const def = catalog.annotations.get(a.annotation)
  const props = def?.props.safeParse(a.props)
  return def?.recipient !== undefined && props?.success === true && def.recipient(props.data) === workroom
}

export const FOLLOW_CONSULT_GONE: AwaitingEndedFollowStepDef = {
  watches: { awaitingEnded: true },
  writes: [TERM_PROPOSAL.id],
  reads: change =>
    "record" in change.on && change.on.subject === TERM_PROPOSAL.id
      ? [{ subject: TERM_PROPOSAL.id, id: change.on.record }]
      : [],
  follow: (change, ctx) => {
    if (!("record" in change.on) || change.on.subject !== TERM_PROPOSAL.id) return {}
    if (change.after !== "removed" && stillTo(ctx.catalog, change.after, change.workroom)) return {}
    // 提案した AI が消したなら、相談は残す（答えるまで決められない）
    if (isAI(change.by) && workroomOfActor(change.by) === change.workroom) return {}
    const proposal = proposalIn(ctx.record(TERM_PROPOSAL.id, change.on.record))
    if (!proposal) return {}
    const note = change.before.id
    const gone = (c: Consult) => c.note === note && c.state === "asking"
    if (!proposal.items.some(i => i.consults?.some(gone))) return {}
    const items = proposal.items.map(i => {
      if (!i.consults?.some(gone)) return i
      const { consults: _old, ...rest } = i
      const left = i.consults.filter(c => !gone(c))
      return left.length > 0 ? { ...rest, consults: left } : rest
    })
    return { records: [{ subject: TERM_PROPOSAL.id, id: proposal.id, record: { ...proposal, items } }] }
  },
}

// 確認待ちの語 item が触る語を、出す時の形で答える（差し替えた後の重なりを確かめる）
const touchedBy = (item: ProposalItem): string[] => touched(item as Proposed)

export const TERM_ANSWER = kit.defineAction({
  id: "term-answer",
  title: "answer about proposed terms",
  aiDescription: `Answer the user, who asked about items of a term proposal of your workroom with a note or a mark (a mark has no text: look at the item again, and say why it is so or give another). answers: for each item asked about, item (its id), note (the id of the last note or mark on it), text (your answer, short, shown to the user under the item), continueIn aiUi when one answer cannot settle it (say so in text: the user's screen asks the user to come and talk with you in your AI program's own UI) and, to change the proposed item, replace (a whole item as ${kit.name("term-propose")} takes; its change may be another). When the term is better left out, say why in text: the user decides, and you cannot withdraw it. The user can decide the proposal when no item waits for your answer. Read the note with note-read too. Returns, for each replaced item, the words like it (hits).`,
  target: "library",
  history: false,
  permissionScope: () => ({ books: [], creates: [] }),
  readsSubjects: () => [TERM_PROPOSAL.id],
  writes: [TERM_PROPOSAL.id],
  args: z.strictObject({
    proposal: idRef(z.string().min(1)),
    answers: z
      .array(
        z.strictObject({
          item: ITEM,
          note: z.string().min(1),
          text: z.string().trim().min(1),
          continueIn: z.literal("aiUi").optional(),
          replace: PROPOSED.optional(),
        }),
      )
      .min(1),
  }),
  run: (library, args, ctx) => {
    const proposal = proposalIn(ctx.record?.(TERM_PROPOSAL.id, args.proposal))
    if (!proposal) return { declined: "there is no such proposal: the user may have decided it" }
    if (workroomOfActor(ctx.actor) !== proposal.workroom)
      return { declined: "only the workroom that proposed the terms answers" }
    const glossary = glossaryIn(library, proposal.project)
    if (!glossary) return { declined: "the project does not use a project glossary" }
    let items: readonly ProposalItem[] = proposal.items
    const replaced = new Set<string>()
    for (const { item: id, note, text, continueIn, replace } of args.answers) {
      const item = waitingItemIn({ ...proposal, items: [...items] }, id)
      const asking = item && askingOf(item)
      if (!item || !asking)
        return {
          declined: `the user does not wait for an answer about item ${id} (answered, or the user stopped asking)`,
        }
      if (asking.note !== note)
        return {
          declined: `the user asked again about item ${id}: read note ${asking.note} too and answer both with it`,
        }
      const consults = (item.consults ?? []).map(
        (c): Consult =>
          c.state === "asking"
            ? {
                ...c,
                state: "answered",
                ...(c === asking ? { answer: text, ...(continueIn ? { continueIn } : {}) } : {}),
              }
            : c,
      )
      const next = replace ? itemOf(replace, id, glossary) : item
      if ("declined" in next) return next
      if (replace) replaced.add(id)
      items = items.map(i => (i.id === id ? { ...next, consults } : i))
    }
    if (replaced.size > 0) {
      const keys = items.filter(waiting).flatMap(touchedBy)
      const twice = keys.find((k, i) => keys.indexOf(k) !== i)
      if (twice !== undefined) return { declined: `two items of the proposal are for the same ${twice}` }
    }
    const next: TermProposal = { ...proposal, items: [...items] }
    const known = waitingItems(proposalsOf(ctx, proposal.project).map(p => (p.id === next.id ? next : p)))
    const hitsAnswer = (item: ProposalItem) => {
      const others = known.filter(w => w.proposal.id !== next.id || w.item.id !== item.id)
      const hits = itemHits(
        item,
        glossary.page,
        others.map(w => ({ word: wordOf(w.item), from: w.proposal.from })),
      )
      return { id: item.id, hits: hits.slice(0, HITS_MAX), more: Math.max(0, hits.length - HITS_MAX) }
    }
    return {
      next: library,
      others: [{ subject: TERM_PROPOSAL.id, id: next.id, record: next }],
      result: { items: next.items.filter(i => replaced.has(i.id)).map(hitsAnswer) },
    }
  },
})

export const TERM_CONSULT_STOP = kit.defineAction({
  id: "term-consult-stop",
  title: "stop asking about proposed terms",
  aiDescription:
    "Stop waiting for the AI's answer about a term proposal (only the user): its terms can be decided again.",
  target: TERM_PROPOSAL.id,
  userOnly: true,
  args: z.strictObject({}),
  run: now => {
    if (now === "none" || !consulting(now)) return { declined: "the user is not asking about this proposal" }
    const stopped = (c: Consult): Consult => (c.state === "asking" ? { ...c, state: "stopped" } : c)
    const items = now.items.map(i => (i.consults ? { ...i, consults: i.consults.map(stopped) } : i))
    return { next: { ...now, items }, result: {} }
  },
})
