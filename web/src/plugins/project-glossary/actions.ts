// プロジェクト用語集のアクション: 用語の行を書く term-set・消す term-remove、分類名を変える category-rename、使わない言葉の一覧をまとめて書く banned-set（どれもページが対象で、利用者だけ）と、
// 用語の行と使わない言葉を全部消す glossary-clear（書庫が対象で、利用者だけ。戻せない）と、
// 用語集を見せる（On）・隠す（Off）glossary-switch（書庫が対象。プロジェクトのプロジェクト情報のブックの用語集のページを、許可スコープの backyardPage で名乗る）。
// 切り替えられる者は、プロジェクト情報のブックを変えられる者（taskboard の認可ステップ release-note-writers が、利用者と管理者のワークルームの AI に絞る）で、Off は利用者だけ。
// Off は用語か使わない言葉が残っていれば断る（隠れた用語集はいつも空。画面は glossary-clear と同じアクションバルクで行う）。
// 切り替わったら、そのプロジェクトのチケットで作業中の AI に知らせ、Off では残る用語提案を同じ書き込みで消し、出した AI に知らせる

import { z } from "zod"
import {
  type ActionContext,
  type Declined,
  type ItemPage,
  idInText,
  idRef,
  isUser,
  NO_RECORD,
  parsedRecord,
  REMOVED,
} from "../../plugin-api"
import { WORKROOM } from "../base"
import {
  bannedOf,
  glossaryIn,
  isGlossaryPage,
  MEANING_FORM,
  PROJECT_GLOSSARY,
  PROJECT_INFO_BACKYARD,
  PROJECT_SUBJECT,
  termsOf,
  withTerms,
} from "./glossary"
import { kit } from "./kit"
import {
  glossaryLine,
  outcomeLines,
  projectOfWork,
  proposalsOf,
  TERM_PROPOSAL,
  type TermProposal,
  TICKET_SUBJECT,
  WORKROOM_SUBJECT,
} from "./proposal"
import { bannedWritten, termRemoved, termWritten } from "./rows"

const ON_GLOSSARIES = { presentations: [kit.name("project-glossary")] }

// ページ page が用語集のページでなければ、その断り
const notGlossary = (page: ItemPage): Declined | undefined =>
  isGlossaryPage(page) ? undefined : { declined: "the page is not a project glossary" }

export const TERM_SET = kit.defineAction({
  id: "term-set",
  attach: ON_GLOSSARIES,
  title: "write glossary term",
  aiDescription:
    "Write a term of a project glossary (only the user): with id, change that row; without it, add a row. category is free text, empty for none. Refused when another row has the same term.",
  target: "page",
  userOnly: true,
  permissionScope: "page",
  args: z.strictObject({
    id: z.string().min(1).optional(),
    term: z.string().trim().min(1),
    meaning: z.string().trim().describe(MEANING_FORM),
    category: z.string().trim(),
  }),
  run: (page, args, ctx) => {
    const wrong = notGlossary(page)
    if (wrong) return wrong
    const done = termWritten(page, args, ctx.newId)
    return "declined" in done ? done : { next: done.page, result: { id: done.id } }
  },
})

export const TERM_REMOVE = kit.defineAction({
  id: "term-remove",
  attach: ON_GLOSSARIES,
  title: "remove glossary term",
  aiDescription: "Remove the term (its id) from a project glossary (only the user).",
  target: "page",
  userOnly: true,
  permissionScope: "page",
  args: z.strictObject({ id: z.string().min(1) }),
  run: (page, args) => {
    const wrong = notGlossary(page)
    if (wrong) return wrong
    const done = termRemoved(page, args.id)
    return "declined" in done ? done : { next: done.page, result: {} }
  },
})

// 確認した分類の全行だけを一度に改名する。確認待ちの提案や他の分類には触れない
export const CATEGORY_RENAME = kit.defineAction({
  id: "category-rename",
  attach: ON_GLOSSARIES,
  title: "Rename category",
  aiDescription:
    "Rename a nonempty category of registered terms (user only). Supply all its term ids in order. The new name must be unused.",
  target: "page",
  userOnly: true,
  permissionScope: "page",
  args: z.strictObject({
    category: z.string().min(1),
    name: z.string().trim().min(1),
    ids: z.array(z.string().min(1)).min(1),
  }),
  run: (page, { category, name, ids }) => {
    const wrong = notGlossary(page)
    if (wrong) return wrong
    const terms = termsOf(page)
    if (terms.some(t => t.category === name))
      return { declined: "category already exists", message: kit.message("Category already exists") }
    const group = terms.filter(t => t.category === category)
    if (group.length !== ids.length || group.some((t, i) => t.id !== ids[i]))
      return { declined: "category changed", message: kit.message("Glossary changed") }
    return {
      next: withTerms(
        page,
        terms.map(t => (t.category === category ? { ...t, category: name } : t)),
      ),
      result: {},
    }
  },
})

export const BANNED_SET = kit.defineAction({
  id: "banned-set",
  attach: ON_GLOSSARIES,
  title: "write words not to use",
  aiDescription:
    "Write the whole list of words the project does not use, in a project glossary (only the user): each with id keeps that one, without id adds one; those left out are removed. instead tells what to say instead. Refused when two have the same word or an id is not in the list.",
  target: "page",
  userOnly: true,
  permissionScope: "page",
  args: z.strictObject({
    // 一覧を開いたあと、別の窓で足した語や直した案内を上書きしない
    expected: z.array(z.strictObject({ id: z.string(), word: z.string(), instead: z.string() })).optional(),
    banned: z.array(
      z.strictObject({ id: z.string().min(1).optional(), word: z.string().trim().min(1), instead: z.string().trim() }),
    ),
  }),
  run: (page, args, ctx) => {
    const wrong = notGlossary(page)
    if (wrong) return wrong
    if (args.expected) {
      const current = bannedOf(page)
      if (
        current.length !== args.expected.length ||
        args.expected.some(
          (r, i) => r.id !== current[i]?.id || r.word !== current[i]?.word || r.instead !== current[i]?.instead,
        )
      )
        return { declined: "words changed", message: kit.message("Glossary changed") }
    }
    const done = bannedWritten(page, args.banned, ctx.newId)
    return "declined" in done ? done : { next: done.page, result: {} }
  },
})

// 変えるのは用語集のページ 1 枚だが、書庫を対象にして画面の履歴に入れない（ページが対象だと、On に戻してから元に戻すで消した用語が戻る。Off で消した用語は戻さない）
export const GLOSSARY_CLEAR = kit.defineAction({
  id: "glossary-clear",
  title: "clear project glossary",
  aiDescription:
    "Remove all the terms and all the words not to use of the project glossary of a project (only the user). It cannot be undone.",
  target: "library",
  userOnly: true,
  history: false,
  permissionScope: "unknown",
  args: z.strictObject({ project: idRef(z.string().min(1)) }),
  run: (library, args) => {
    const glossary = glossaryIn(library, args.project)
    if (!glossary) return { declined: "the project does not use a project glossary" }
    const { terms: _terms, banned: _banned, ...emptied } = glossary.page as Readonly<Record<string, unknown>>
    return {
      next: {
        folders: library.folders,
        pages: { ...library.pages, [glossary.page.id]: emptied as (typeof library.pages)[string] },
      },
      result: {},
    }
  },
})

// 切り替えの値: 見せる（On）か隠す（Off）か
const SWITCH_STATES = ["on", "off"] as const

export const GLOSSARY_SWITCH = kit.defineAction({
  id: "glossary-switch",
  title: "switch project glossary",
  aiDescription:
    "Turn the project glossary of a project on (state on: its page is shown in the project's book of the project info folder) or off (state off: the page is hidden and the term proposals not decided yet are removed; refused while it has terms or words not to use, which glossary-clear removes). The AIs working on the project's tickets, and those whose proposals are removed, are told. Only the user and the administrator's workroom can turn it on, and only the user can turn it off.",
  target: "library",
  history: false,
  permissionScope: {
    backyardPage: {
      backyard: PROJECT_INFO_BACKYARD,
      workKey: { subject: PROJECT_SUBJECT, id: "project" },
      type: PROJECT_GLOSSARY.id,
    },
    where: "hide",
  },
  readsSubjects: catalog => [TERM_PROPOSAL.id, WORKROOM_SUBJECT, TICKET_SUBJECT].filter(s => catalog.subjects.has(s)),
  writes: [TERM_PROPOSAL.id],
  args: z.strictObject({ project: z.string().min(1), state: z.enum(SWITCH_STATES) }),
  run: (library, args, ctx) => {
    const id = ctx.namedPage
    const page = id === undefined ? undefined : library.pages[id]
    if (id === undefined || page === undefined) return { declined: "the project has no glossary" }
    if (args.state === "off" && !isUser(ctx.actor)) return { declined: "only the user can turn a project glossary off" }
    if (args.state === "off" && (termsOf(page).length > 0 || bannedOf(page).length > 0))
      return { declined: "the project glossary still has terms or words not to use (remove them with glossary-clear)" }
    const { hidden, ...shown } = page
    const next = args.state === "off" ? { ...shown, hidden: true as const } : shown
    // 書庫で変えるのは、名乗ったページの行の hidden だけ
    const pages = { ...library.pages, [id]: next }
    const dropped = args.state === "off" ? proposalsOf(ctx, args.project) : []
    const payloads = (hidden === true) === (args.state === "off") ? [] : switchNotices(ctx, args, page, dropped)
    return {
      next: { folders: library.folders, pages },
      others: dropped.map(p => ({ subject: TERM_PROPOSAL.id, id: p.id, record: REMOVED })),
      ...(payloads.length > 0 ? { payloads } : {}),
      result: {},
    }
  },
})

// 切り替えを知らせる 1 通ずつ: そのプロジェクトのチケットで作業中のワークルームと、Off で消した提案 dropped を出したワークルームの AI に（両方なら 1 通にまとめる）
function switchNotices(
  ctx: ActionContext,
  { project, state }: { project: string; state: (typeof SWITCH_STATES)[number] },
  page: { id: string },
  dropped: readonly TermProposal[],
) {
  const read = { record: ctx.record ?? (() => NO_RECORD) }
  return (ctx.find?.(WORKROOM_SUBJECT, []) ?? []).flatMap(r => {
    const room = parsedRecord(WORKROOM, r)
    if (room === NO_RECORD) return []
    const working = projectOfWork(ctx.catalog, read, room.work) === project
    const lost = dropped.filter(p => p.workroom === room.id)
    if (!working && lost.length === 0) return []
    const text = [
      state === "on"
        ? `The project glossary was turned on. ${glossaryLine(project, page)}`
        : `The glossary of project ${idInText(project)} was turned off: do not propose terms for it.`,
      ...lost.map(p => `The terms you proposed were removed:\n${outcomeLines(p, "removed without being decided")}`),
    ].join("\n")
    return [{ to: { workroom: room.name }, text, noRecipient: "skip" as const }]
  })
}
