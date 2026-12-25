// 郵便のアクションと base の郵便の種類（手紙）: 送る mail-send（AI も送れる）、見た・行き先を見た・消すは利用者だけ（on の record で郵便を指す）

import { z } from "zod"
import { idInText } from "../../../core/id-in-text"
import { NO_RECORD, REMOVED } from "../../../core/records"
import { ASSET_ID } from "../assets/kinds"
import { CalloutsSchema, calloutsInput, MAX_CALLOUTS } from "../callouts/callouts"
import { kit } from "../kit"
import { MAX_SNIPPETS, SnippetsSchema, snippetsInput } from "../snippets/snippets"
import { MailAttachmentSchema } from "./attachment"
import { LETTER_BODY_MAX, LETTER_IMAGES_MAX, LETTER_TITLE_MAX, PlaceArgSchema, SENT_BODY_MAX } from "./mail"
import { ticketsOnRemoved } from "./removed"
import { MAIL, mailAdded, readsMailSender } from "./subject"

const LetterSchema = z.strictObject({
  title: z.string().trim().min(1).max(LETTER_TITLE_MAX).describe("The title"), // 一覧・しおり・郵便箱の画面の見出し
  body: z.string().max(LETTER_BODY_MAX).describe("The body (may be empty)"),
  images: z.array(ASSET_ID).max(LETTER_IMAGES_MAX).optional().describe("The ids of the images put with it, in order"),
  callouts: CalloutsSchema.optional().describe("Texts the user only reads, each in a box with its title and kind"),
  snippets: SnippetsSchema.optional().describe("Texts for the user to copy, each in a box with a Copy button"),
  // 郵便添付（ペアリングしたホストの利用者が送った手紙だけが持つ）と、書庫に置いた写し（置いていなければ無い。あとで消したかは書庫で見る）
  attachment: MailAttachmentSchema.optional(),
  placed: z.strictObject({ kind: z.enum(["page", "binder", "book"]), id: z.string().min(1) }).optional(),
})

// 手紙の画像の並び（重ならない）
export const LetterImagesSchema = LetterSchema.shape.images.unwrap().refine(ids => new Set(ids).size === ids.length, {
  message: "the same image twice",
})
export type LetterProps = z.output<typeof LetterSchema>

export const MAIL_LETTER = kit.defineMail({
  id: "letter",
  title: "Mail letter",
  aiDescription:
    "A letter to the user, which may point at a place (a book, a page, things on the page, or a record). The user moves to the place from it. A letter from a person of a paired host has no place.",
  props: LetterSchema,
  aiBrief: (p: LetterProps) => p.title,
  // 一覧・しおり・郵便箱の画面に出す題と本文と、郵便箱の画面に出すコールアウト・スニペット・添えた画像
  shown: {
    title: (p: LetterProps) => p.title,
    body: (p: LetterProps) => p.body,
    callouts: (p: LetterProps) => p.callouts ?? [],
    snippets: (p: LetterProps) => p.snippets ?? [],
    images: (p: LetterProps) => p.images ?? [],
  },
})

// 宛先の郵便（on の record）だけで行うアクションの引数
const NO_ARGS = z.strictObject({})

// 長い文の書き先: ブックのページに書き、行き先で案内する
const MOVE_TO_PAGE = "write what is longer on a page of a book and point the letter at it with to"

export const MAIL_SEND = kit.defineAction({
  id: "mail-send",
  aiDescription:
    "Send a letter to the user's mailbox (it shows at once on the user's screen, wherever the user is). from is a short name telling who sends it (use the same name all through your session, such as your task or work name). title (80 characters at most) and body (optional, 300 characters at most) are the letter; body is Markdown. callouts (what the user only reads but should notice) and snippets (what the user copies and pastes) are shown in boxes under the body, counted apart from it. images (up to " +
    LETTER_IMAGES_MAX +
    ") are images made with import_image (their asset ids), shown under them. Keep the letter short: " +
    MOVE_TO_PAGE +
    ". to points at a place the user can move to from the letter: either a book (or a binder that is not in a book) and optionally a page of it and things (ids) on that page, or a page alone ({page}, with or without ids: a page wherever it is, such as one that is not in a book), or a record ({kind, id}, as read_records names it, such as a ticket; only a kind of record a screen of the user's shows, otherwise refused). When the letter is about a page, give that page in to.page: with only a book, the user lands on whatever page of it was open last. Whether the place is there is not checked now (if it is gone when the user opens the letter, the user is told). The mailbox keeps the newest 200 letters (seen ones go first). Returns the letter's id; read_records (kind @matomezu/base:mail) tells later whether the user saw it and the place. To ask whether your current work may be closed, use " +
    kit.name("close-request-open") +
    " instead.",
  title: "Send mail",
  target: MAIL.id,
  reads: (_, actor) => readsMailSender(actor),
  args: z.strictObject({
    from: z.string().trim().min(1).max(40),
    title: LetterSchema.shape.title,
    body: z.string().max(SENT_BODY_MAX).optional(),
    callouts: calloutsInput({
      tooLong: MOVE_TO_PAGE,
      description: `What the user only reads but should notice (such as a caution, or a short list), each in a box with its title, shown under the body, ${MAX_CALLOUTS} at most and each kind once. What the user copies goes in snippets`,
    }).optional(),
    snippets: snippetsInput({
      tooLong:
        "too long for a snippet: a snippet is only what the user copies; show what is only to be read in callouts, and where to paste it goes in the body or the label",
      description: `Texts for the user to copy and paste as they are (such as a command, or a message to paste to another AI), each in a box with a Copy button that copies the whole text, shown under the body and the callouts, ${MAX_SNIPPETS} at most. Put in each text only what is pasted, so that it is used without cutting anything out: where to paste it and what to do before or after go in the body or the label, not in the text. What the user only reads goes in callouts`,
    }).optional(),
    images: LetterImagesSchema.optional(),
    to: PlaceArgSchema.optional(),
  }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this sends a new mail: leave on out" }
    const added = mailAdded(ctx, {
      mail: MAIL_LETTER.id,
      from: args.from,
      sentAt: ctx.now,
      ...(args.to ? { to: args.to } : {}),
      props: {
        title: args.title,
        body: args.body ?? "",
        ...(args.callouts ? { callouts: args.callouts } : {}),
        ...(args.snippets ? { snippets: args.snippets } : {}),
        ...(args.images?.length ? { images: args.images } : {}),
      } satisfies LetterProps,
    })
    if ("declined" in added) return added
    return {
      next: added.next,
      result: { mail: added.next.id },
    }
  },
})

export const MAIL_SEEN = kit.defineAction({
  id: "mail-seen",
  aiDescription:
    "Done by the user's screen when the user opens the letter named by on.record, or handles it from the notice beside its sender in the participant list (only the user). Refused if it was seen.",
  title: "Mark mail seen",
  target: MAIL.id,
  userOnly: true,
  bulk: "alone", // 見た事は、同じ処理のほかのアクションが断られても変わらない
  args: NO_ARGS,
  run: (now, _, ctx) =>
    now === NO_RECORD
      ? { declined: "name the mail with on.record" }
      : now.seenAt
        ? { declined: `the mail ${idInText(now.id)} was seen already` }
        : { next: { ...now, seenAt: ctx.now }, result: {} },
})

export const MAIL_VISITED = kit.defineAction({
  id: "mail-visited",
  aiDescription:
    "Done by the user's screen when the place the letter named by on.record points at is shown to the user (only the user). Refused if it has no place or it was shown.",
  title: "Mark mail place seen",
  target: MAIL.id,
  userOnly: true,
  bulk: "alone", // 見た事は、同じ処理のほかのアクションが断られても変わらない
  args: NO_ARGS,
  run: (now, _, ctx) =>
    now === NO_RECORD
      ? { declined: "name the mail with on.record" }
      : !now.to
        ? { declined: `the mail ${idInText(now.id)} points at no place` }
        : now.visitedAt
          ? { declined: `the place of the mail ${idInText(now.id)} was shown already` }
          : { next: { ...now, visitedAt: ctx.now }, result: {} },
})

export const MAIL_REMOVE = kit.defineAction({
  id: "mail-remove",
  aiDescription: "Remove the letter named by on.record from the mailbox (only the user).",
  title: "Remove mail",
  target: MAIL.id,
  userOnly: true,
  args: NO_ARGS,
  // 消す郵便の種類が答えた AI 編集チケットの変え方も返す（removed.ts）
  run: (now, _, ctx) =>
    now === NO_RECORD
      ? { declined: "name the mail to remove with on.record" }
      : { next: REMOVED, result: {}, aiEditTickets: ticketsOnRemoved(ctx.catalog, [now], "user") },
})
