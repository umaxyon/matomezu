// ノートの行を書くアクション（書庫が対象）: 足す note-line-add・直す note-line-update（区分を変えると、もう片方のノートへ移す）・消す note-line-remove。
// ワークルームノートと運用ノートは、ページの id でなく、ワークルームとノートの区分で書く先を決める。ワークルーム自身のワーカーブックが無ければ、ノートのページと一緒に同じ書き込みで作る（base の withWorkroomBook）。
// 管理者ノートとプロジェクトの管理者ノートは、ページの id で書く先を決める（ページはバックヤードの持ち主が作る）。行は管理者ノートどうし・ワークルームのノートどうしの外へは移さない。
// 書いたあとのノートの字数が上限（利用者の設定）を超え、前より増えるなら断る（消すことと、超えたノートから移すことは通る）。書ける者は認可ステップ note-writers
import { z } from "zod"
import {
  type ActionContext,
  type Declined,
  idInText,
  idRef,
  isUser,
  NO_WORKROOM,
  pagesOf,
  type RecordReader,
  workroomOfActor,
} from "../../../plugin-api"
import { CANNOT_WRITE, isWorkroomPage, withWorkroomBook, workerBookReadsOf } from "../../base"
import { kit } from "./kit"
import { ADMIN_LINES, charsOf, linesOfPage, NOTE_LINE, type NoteLine, overLimitOf } from "./line"
import { isAdminKind, NOTE_KIND, type NoteKind, noteKindOf, WORKROOM_NOTE } from "./note"
import { LIMIT_SETTINGS, limitOf } from "./settings"

// 上限で断るときの断りの種類
const OVER_LIMIT = kit.name("over-limit")

// 断りの文で呼ぶノートの名前
const KIND_NAMES: Readonly<Record<NoteKind, string>> = {
  workroom: "workroom note",
  operations: "operations note",
  admin: "administrator's note",
  "project-admin": "project's administrator's note",
}

// 上限で断るときに id を添える、古い行の数
const OLDEST_SHOWN = 5

// 3 つのアクションの説明に 1 回だけ書く、どちらのノートに何を書くか
const NOTES_GUIDE =
  "Each workroom has two workroom notebooks on pages of its own worker book, kept across sessions so that the next AI in the workroom can go on: " +
  "the workroom note (kind workroom) is the state now: what is half done, what you wait for and from whom, what to do next; " +
  "the operations note (kind operations) is what stays true for a long time: how to work here, the environment and its traps. " +
  "Do not write here what belongs to a work (such as a ticket): write it in that work's record, as the actions of its plugin tell, so that it stays with the work. " +
  "Do not copy what you wait for that matomezu tells you when you join (your open answer sheets, your close request and your change proposal mails): write only what you wait for that is kept nowhere else, such as a reply from another workroom. " +
  "Keep lines short, one fact each. Write a line when it happens (you start waiting for an answer, you leave something half done) and change or remove it when it is settled, rather than rewriting the notes at the end; several changes go in one perform with actions. When a line of the workroom note will matter for long, move it to the operations note (note-line-update with kind); remove lines that no longer hold. " +
  "Each line shows how many days ago it was written or changed. Each note has a limit of characters (the user's settings): a write that makes a note longer than its limit is refused, with the oldest lines' ids; remove or move lines first. " +
  "Besides, the administrator's rules are kept for whoever is the administrator: the administrator's note (kind admin: the rules for all projects) and each project's administrator's note (kind project-admin: the rules of that project only), given by page. Only the administrator's AI and the user write them; when you are the administrator, matomezu gives you their pages when you join. Write there only what the next administrator needs, not what belongs to your workroom (its environment stays in your operations note)."

// 行う者 actor が書くワークルーム（利用者は引数 given で名指す。AI は自分のワークルームだけ）
function roomOf(ctx: ActionContext, given: string | undefined): string | Declined {
  if (isUser(ctx.actor))
    return given ?? { declined: "name the workroom whose workroom note or operations note to write (workroom)" }
  const own = workroomOfActor(ctx.actor)
  if (own === NO_WORKROOM) return { declined: "join a workroom first" }
  if (given !== undefined && given !== own)
    return { declined: "you can write only your own workroom's workroom note and operations note" }
  return own
}

// 書庫 library のワークルーム room 自身のワーカーブックの、区分 kind のノートのページの id と、書いた書庫（ブックとノートのページが無ければ作る）
function notePageIn(library: Library, room: string, kind: NoteKind, ctx: ActionContext) {
  return withWorkroomBook<string>(library, room, ctx, book => {
    const page = (pagesOf(book) as readonly Readonly<Record<string, unknown>>[]).find(p =>
      isWorkroomPage(p, WORKROOM_NOTE.id, { which: kind }),
    )
    const id = page?.id
    return typeof id === "string"
      ? { book, result: id }
      : { declined: "the page of the workroom note or operations note could not be made" }
  })
}

// 書庫 library の、管理者が替わっても渡るノート（区分 kind）のページ page の id（そのページでなければ断りのわけ）
function adminPageIn(library: Library, kind: NoteKind, page: string | undefined): string | Declined {
  if (page === undefined) return { declined: `give the page of the ${KIND_NAMES[kind]} (page)` }
  if (noteKindOf(library.pages[page] ?? {}) !== kind)
    return { declined: `${idInText(page)} is not a page of the ${KIND_NAMES[kind]}` }
  return page
}

// ページ page（区分 kind）の行 lines を、行 changed に置き換えた（無ければ足した）とき、上限を超えて前より増えるなら断りのわけ
function overLimit(
  ctx: ActionContext,
  kind: NoteKind,
  lines: readonly NoteLine[],
  changed: NoteLine,
): Declined | undefined {
  const limit = limitOf(kind, ctx.setting?.(LIMIT_SETTINGS[kind]))
  const { before, after, refused } = overLimitOf(lines, changed, limit)
  if (!refused) return undefined
  const oldest = [...lines]
    .reverse()
    .slice(0, OLDEST_SHOWN)
    .map(l => `${idInText(l.id)} (${charsOf(l.text)})`)
  return {
    declined:
      `the ${KIND_NAMES[kind]} would have ${after} characters, over its limit of ${limit} (it has ${before} now): remove or move lines first` +
      (oldest.length > 0 ? `; the oldest lines (characters): ${oldest.join(", ")}` : ""),
    kind: OVER_LIMIT,
  }
}

// 書庫（ページとフォルダ）
type Library = Parameters<typeof withWorkroomBook>[0]

// アクションの文脈 ctx の、readsSubjects の種類を探す口
const finderIn = (ctx: ActionContext): Pick<RecordReader, "find"> => ({
  find: (subject, where) => ctx.find?.(subject, where) ?? [],
})

const lineOf = (ctx: ActionContext, id: string): NoteLine | undefined => {
  const line = NOTE_LINE.record.safeParse(ctx.record?.(NOTE_LINE.id, id))
  return line.success ? line.data : undefined
}

const READS = (catalog: Parameters<typeof workerBookReadsOf>[0]) => [NOTE_LINE.id, ...workerBookReadsOf(catalog)]
const READS_SETTINGS = Object.values(LIMIT_SETTINGS)

export const NOTE_LINE_ADD = kit.defineAction({
  id: "note-line-add",
  title: "add workroom note line",
  aiDescription: `Add a line text to your workroom's workroom note (kind workroom) or operations note (kind operations), or to the administrator's note (kind admin) or a project's administrator's note (kind project-admin) given by page. ${NOTES_GUIDE} Returns the line's id.`,
  target: "library",
  permissionScope: "unknown",
  readsSubjects: READS,
  readsSettings: READS_SETTINGS,
  writes: [NOTE_LINE.id],
  args: z.strictObject({
    kind: NOTE_KIND,
    text: z.string().trim().min(1),
    workroom: idRef(z.string().min(1))
      .optional()
      .describe("For a workroom note or operations note: only the user names it; an AI writes its own workroom's"),
    page: idRef(z.string().min(1))
      .optional()
      .describe("For the administrator's note and a project's administrator's note: the page to write"),
  }),
  run: (library, args, ctx) => {
    if (isAdminKind(args.kind)) {
      const page = adminPageIn(library, args.kind, args.page)
      if (typeof page !== "string") return page
      const line: NoteLine = { id: ctx.newId(), workroom: ADMIN_LINES, page, text: args.text, at: ctx.now }
      const over = overLimit(ctx, args.kind, linesOfPage(finderIn(ctx), page), line)
      if (over) return over
      return {
        next: library,
        others: [{ subject: NOTE_LINE.id, id: line.id, record: line }],
        result: { line: line.id },
      }
    }
    const room = roomOf(ctx, args.workroom)
    if (typeof room !== "string") return room
    const made = notePageIn(library, room, args.kind, ctx)
    if (made === CANNOT_WRITE) return null
    if ("declined" in made) return made
    const line: NoteLine = { id: ctx.newId(), workroom: room, page: made.result, text: args.text, at: ctx.now }
    const over = overLimit(ctx, args.kind, linesOfPage(finderIn(ctx), made.result), line)
    if (over) return over
    return {
      next: made.next,
      others: [{ subject: NOTE_LINE.id, id: line.id, record: line }],
      result: { line: line.id },
    }
  },
})

export const NOTE_LINE_UPDATE = kit.defineAction({
  id: "note-line-update",
  title: "update workroom note line",
  aiDescription: `Change the line (its id) of a note: text replaces its text, kind moves a line of a workroom note or operations note to the workroom note (workroom) or the operations note (operations) of the same workroom. A line is not moved between a workroom's notes and the administrator's notes (add it there and remove it here). The line is dated again. ${NOTES_GUIDE}`,
  target: "library",
  permissionScope: "unknown",
  readsSubjects: READS,
  readsSettings: READS_SETTINGS,
  writes: [NOTE_LINE.id],
  args: z.strictObject({
    line: z.string().min(1),
    text: z.string().trim().min(1).optional(),
    kind: NOTE_KIND.optional(),
  }),
  run: (library, args, ctx) => {
    const line = lineOf(ctx, args.line)
    if (!line) return { declined: `no such line of a note: ${args.line}` }
    const from = noteKindOf(library.pages[line.page] ?? {})
    if (line.workroom === ADMIN_LINES) {
      if (args.kind !== undefined && args.kind !== from)
        return {
          declined:
            "a line of the administrator's notes stays in its note: add it to the other note and remove it here",
        }
      const changed: NoteLine = { ...line, text: args.text ?? line.text, at: ctx.now }
      const over = from && overLimit(ctx, from, linesOfPage(finderIn(ctx), line.page), changed)
      if (over) return over
      return { next: library, others: [{ subject: NOTE_LINE.id, id: line.id, record: changed }], result: {} }
    }
    if (args.kind !== undefined && isAdminKind(args.kind))
      return {
        declined:
          "a line of a workroom's notes is not moved to the administrator's notes: add it there (with page) and remove it here",
      }
    const room = roomOf(ctx, line.workroom)
    if (typeof room !== "string") return room
    const to = args.kind === undefined ? { next: library, page: line.page } : moveTo(library, room, args.kind, ctx)
    if (to === null || "declined" in to) return to
    const kind = args.kind ?? from
    const changed: NoteLine = { ...line, page: to.page, text: args.text ?? line.text, at: ctx.now }
    const over = kind && overLimit(ctx, kind, linesOfPage(finderIn(ctx), to.page), changed)
    if (over) return over
    return { next: to.next, others: [{ subject: NOTE_LINE.id, id: line.id, record: changed }], result: {} }
  },
})

// 区分 kind のノートへ移すときの、書いた書庫と移す先のページ（書けなければ null）
function moveTo(library: Library, room: string, kind: NoteKind, ctx: ActionContext) {
  const made = notePageIn(library, room, kind, ctx)
  if (made === CANNOT_WRITE) return null
  return "declined" in made ? made : { next: made.next, page: made.result }
}

export const NOTE_LINE_REMOVE = kit.defineAction({
  id: "note-line-remove",
  title: "remove workroom note line",
  aiDescription: `Remove the line (its id) from a note. ${NOTES_GUIDE}`,
  target: "library",
  permissionScope: "unknown",
  readsSubjects: READS,
  writes: [NOTE_LINE.id],
  args: z.strictObject({ line: z.string().min(1) }),
  run: (library, args, ctx) => {
    const line = lineOf(ctx, args.line)
    if (!line) return { declined: `no such line of a note: ${args.line}` }
    if (line.workroom !== ADMIN_LINES) {
      const room = roomOf(ctx, line.workroom)
      if (typeof room !== "string") return room
    }
    return { next: library, others: [{ subject: NOTE_LINE.id, id: line.id, record: "removed" }], result: {} }
  },
})
