// プロジェクト用語集のアクション: 用語の行を書く term-set・消す term-remove、使わない言葉を書く banned-set・消す banned-remove（どれもページが対象で、利用者だけ）と、
// 用語集を見せる（On）・隠す（Off）glossary-switch（書庫が対象。プロジェクトのプロジェクト情報のブックの用語集のページを、許可スコープの backyardPage で名乗る）。
// 切り替えられる者は、プロジェクト情報のブックを変えられる者（taskboard の認可ステップ release-note-writers が、利用者と管理者のワークルームの AI に絞る）
import { z } from "zod"
import { type Declined, type ItemPage, idInText } from "../../../plugin-api"
import { contentIdMaker } from "../../base"
import {
  type Banned,
  bannedOf,
  isGlossaryPage,
  NO_CATEGORY,
  PROJECT_GLOSSARY,
  PROJECT_INFO_BACKYARD,
  PROJECT_SUBJECT,
  type Term,
  termsOf,
  withBanned,
  withTerms,
} from "./glossary"
import { kit } from "./kit"

const ON_GLOSSARIES = { presentations: [kit.name("project-glossary")] }

// ページ page が用語集のページでなければ、その断り
const notGlossary = (page: ItemPage): Declined | undefined =>
  isGlossaryPage(page) ? undefined : { declined: "the page is not a project glossary" }

// 並び rows の id の行を row に替えた並び（id が無ければ末尾に足す。足すのに id を振るのは呼ぶ側）
const withRow = <R extends { id: string }>(rows: readonly R[], row: R): readonly R[] =>
  rows.some(r => r.id === row.id) ? rows.map(r => (r.id === row.id ? row : r)) : [...rows, row]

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
    meaning: z.string().trim(),
    category: z.string().trim(),
  }),
  run: (page, args, ctx) => {
    const wrong = notGlossary(page)
    if (wrong) return wrong
    const terms = termsOf(page)
    if (args.id !== undefined && !terms.some(t => t.id === args.id))
      return { declined: `there is no term ${idInText(args.id)} in the glossary` }
    if (terms.some(t => t.id !== args.id && t.term === args.term))
      return { declined: `the glossary already has the term ${args.term}` }
    const id = args.id ?? contentIdMaker(page, ctx.newId)()
    const row: Term = { id, term: args.term, meaning: args.meaning, category: args.category || NO_CATEGORY }
    return { next: withTerms(page, withRow(terms, row)), result: { id } }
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
    const terms = termsOf(page)
    if (!terms.some(t => t.id === args.id)) return { declined: `there is no term ${idInText(args.id)} in the glossary` }
    return {
      next: withTerms(
        page,
        terms.filter(t => t.id !== args.id),
      ),
      result: {},
    }
  },
})

export const BANNED_SET = kit.defineAction({
  id: "banned-set",
  attach: ON_GLOSSARIES,
  title: "write word not to use",
  aiDescription:
    "Write a word the project does not use, in a project glossary (only the user): with id, change that one; without it, add one. instead tells what to say instead. Refused when another has the same word.",
  target: "page",
  userOnly: true,
  permissionScope: "page",
  args: z.strictObject({
    id: z.string().min(1).optional(),
    word: z.string().trim().min(1),
    instead: z.string().trim(),
  }),
  run: (page, args, ctx) => {
    const wrong = notGlossary(page)
    if (wrong) return wrong
    const banned = bannedOf(page)
    if (args.id !== undefined && !banned.some(b => b.id === args.id))
      return { declined: `there is no word not to use ${idInText(args.id)} in the glossary` }
    if (banned.some(b => b.id !== args.id && b.word === args.word))
      return { declined: `the glossary already has the word not to use ${args.word}` }
    const id = args.id ?? contentIdMaker(page, ctx.newId)()
    const row: Banned = { id, word: args.word, instead: args.instead }
    return { next: withBanned(page, withRow(banned, row)), result: { id } }
  },
})

export const BANNED_REMOVE = kit.defineAction({
  id: "banned-remove",
  attach: ON_GLOSSARIES,
  title: "remove word not to use",
  aiDescription: "Remove the word not to use (its id) from a project glossary (only the user).",
  target: "page",
  userOnly: true,
  permissionScope: "page",
  args: z.strictObject({ id: z.string().min(1) }),
  run: (page, args) => {
    const wrong = notGlossary(page)
    if (wrong) return wrong
    const banned = bannedOf(page)
    if (!banned.some(b => b.id === args.id))
      return { declined: `there is no word not to use ${idInText(args.id)} in the glossary` }
    return {
      next: withBanned(
        page,
        banned.filter(b => b.id !== args.id),
      ),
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
    "Turn the project glossary of a project on (state on: its page is shown in the project's book of the project info folder) or off (state off: the page is hidden, its terms are kept). Only the user and the administrator's workroom can.",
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
  args: z.strictObject({ project: z.string().min(1), state: z.enum(SWITCH_STATES) }),
  run: (library, args, ctx) => {
    const id = ctx.namedPage
    const page = id === undefined ? undefined : library.pages[id]
    if (id === undefined || page === undefined) return { declined: "the project has no glossary" }
    const { hidden: _, ...shown } = page
    const next = args.state === "off" ? { ...shown, hidden: true as const } : shown
    // 変えるのは、名乗ったページの行の hidden だけ
    const pages = { ...library.pages, [id]: next }
    return { next: { folders: library.folders, pages }, result: {} }
  },
})
