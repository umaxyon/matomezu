// 使い方のツアー「郵便の読み方」で見せる郵便とレター（ツアー用データ）: 練習用の AI からの 2 通（読んだ物と、ツアー用のブックを指すまだ読んでいない物）・
// 人からの 1 通・送信箱の下書き 1 通。質問は、question プラグインと answer-sheet のツアー用データのアクションが足す（並びは tour.ts）
import { z } from "zod"
import type { MessageKey } from "../../../core/catalog"
import { translate } from "../../../core/i18n/i18n"
import { NO_RECORD } from "../../../core/records"
import { kit } from "../kit"
import { TourAISchema } from "../participant/tour-ai"
import { WORKROOM } from "../participant/workroom"
import { lastMade, MadeBookSchema, NOT_MADE, TourDataArgsSchema } from "../usage-tour/usage-tour"
import { type LetterProps, MAIL_LETTER } from "./actions"
import { OUTBOX_LETTER, type OutboxLetter } from "./outbox-letter"
import { MAIL, READS_MAILBOX_KEYS, tourMailAdded, tourPersonMailAdded, workroomNameIn } from "./subject"

export const TOUR_MAILS_MAKE = kit.defineAction({
  id: "tour-mails-make",
  title: "Make the mail of the mail tour",
  aiDescription:
    "Make the mail the usage tour of the mailbox shows: two letters from the practice AI, one from a person, and a draft in the outbox. matomezu does it in the window only, when the user starts the tour, and it is gone when the tour ends.",
  target: MAIL.id,
  userOnly: true,
  windowOnly: true,
  writes: [OUTBOX_LETTER.id],
  reads: ({ made }) => {
    const ai = lastMade(made, TourAISchema)
    return [...READS_MAILBOX_KEYS(), ...(ai === NOT_MADE ? [] : [{ subject: WORKROOM.id, id: ai.workroom }])]
  },
  args: TourDataArgsSchema,
  run: (now, { made }, ctx) => {
    if (now !== NO_RECORD) return { declined: "this makes new mail: leave on out" }
    const ai = lastMade(made, TourAISchema)
    const to = lastMade(made, MadeBookSchema)
    if (ai === NOT_MADE || to === NOT_MADE) return { declined: "the tour has made no practice AI or no book yet" }
    const from = workroomNameIn(ctx, ai.workroom)
    if (typeof from !== "string") return { declined: "the workroom of the practice AI is not there" }
    const say = (key: MessageKey) => translate(ctx.catalog.messages, ctx.lang, key)
    const letter = (title: MessageKey, body: MessageKey) => ({
      mail: MAIL_LETTER.id,
      sentAt: ctx.now,
      props: { title: say(title), body: say(body) } satisfies LetterProps,
    })
    const read = tourMailAdded(ctx, ai, {
      ...letter(kit.message("Tour mail: checked"), kit.message("Tour mail: checked body")),
      from,
      seenAt: ctx.now,
    })
    const person = tourPersonMailAdded(ctx, {
      ...letter(kit.message("Tour mail: meeting"), kit.message("Tour mail: meeting body")),
      from: say(kit.message("Tour mail: person")),
    })
    const unread = tourMailAdded(ctx, ai, {
      ...letter(kit.message("Tour mail: fixed"), kit.message("Tour mail: fixed body")),
      from,
      to,
    })
    if ("declined" in read) return read
    if ("declined" in person) return person
    if ("declined" in unread) return unread
    const draft: OutboxLetter = {
      id: ctx.newId(),
      title: say(kit.message("Tour mail: draft")),
      body: say(kit.message("Tour mail: draft body")),
      state: "draft",
      writtenAt: ctx.now,
    }
    return {
      next: unread.next,
      others: [
        ...[read.next, person.next].map(m => ({ subject: MAIL.id, id: m.id, record: m })),
        { subject: OUTBOX_LETTER.id, id: draft.id, record: draft },
      ],
      result: { unread: unread.next.id, read: read.next.id, person: person.next.id, draft: draft.id },
    }
  },
})

// TOUR_MAILS_MAKE が返す物（ツアーが選んで見せる郵便とレターの id）
export const TourMailsSchema = z.object({
  unread: z.string().min(1),
  read: z.string().min(1),
  person: z.string().min(1),
  draft: z.string().min(1),
})
