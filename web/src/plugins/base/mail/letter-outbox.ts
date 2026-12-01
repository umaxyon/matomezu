// 送信箱: 利用者がペアリングしたホストの利用者（受け手）へ書いた手紙（レター）のレコードの種類と、送る・受ける・届かなかった・消すのアクション。
// 送ると、受け手のホストの郵便の受け口（mail-receive。利用者が見ていなくても受けるレシーバー）へ 1 通を送り、画像は封筒に添えて受け手のホストが取る。
// 届かなかったら（つながらない・断られた など、どの理由でも）、レターを下書きに戻して理由を残す。届いた事は知らせが無いので、送ったままを届いたとみなす
import { z } from "zod"
import { UNDELIVERED_ARGS } from "../../../core/def/action"
import { kit } from "../kit"
import { LetterImagesSchema, type LetterProps, MAIL_LETTER } from "./actions"
import { imagesIn } from "./letter-images"
import { LETTER_BODY_MAX, LETTER_IMAGES_MAX, LETTER_TITLE_MAX } from "./mail"
import { MAIL, mailAdded, READS_MAILBOX_KEYS } from "./subject"

// レターの状態: 下書き（まだ送っていない・届かなかった）と、送った
export const OUTBOX_LETTER_STATES = ["draft", "sent"] as const

const OutboxLetterSchema = z.object({
  id: z.string().min(1),
  addressee: z.string().min(1), // 受け手のペアリングしたホストの id
  title: z.string().trim().min(1).max(LETTER_TITLE_MAX),
  body: z.string().max(LETTER_BODY_MAX),
  images: LetterImagesSchema.optional(),
  state: z.enum(OUTBOX_LETTER_STATES),
  writtenAt: z.string(), // 書いた（送った・下書きに戻った）時点。送信箱はこの新しい順
  undelivered: z.string().optional(), // 下書きに戻ったときの、届かなかった理由（届かなかった結果の reason。画面が短い文にする）
})
export type OutboxLetter = z.output<typeof OutboxLetterSchema>

// 送信箱のレターの並び（新しい順）
export const outboxInOrder = (letters: readonly OutboxLetter[]): readonly OutboxLetter[] =>
  [...letters].sort((a, b) => b.writtenAt.localeCompare(a.writtenAt))

export const OUTBOX_LETTER = kit.defineSubject({
  id: "outbox-letter",
  title: "Outbox letter",
  aiDescription:
    "A letter the user wrote to the user of a paired host (addressee: that host's id): title, body, images (asset ids), state (draft: not sent, or it did not arrive, with undelivered telling why; sent) and writtenAt.",
  record: OutboxLetterSchema,
  keys: {
    state: { type: "text", of: l => l.state },
    writtenAt: { type: "text", of: l => l.writtenAt },
  },
  aiList: { order: { key: "writtenAt", dir: "desc" }, limit: 20 },
  aiBrief: l => l.title,
  aiRow: l => ({
    addressee: l.addressee,
    state: l.state,
    writtenAt: l.writtenAt,
    images: l.images?.length ?? 0,
    ...(l.undelivered ? { undelivered: l.undelivered } : {}),
  }),
  // 添えた画像は、レターがある間は消さない（下書きを送り直すときと、受け手のホストが取りに来るときに使う）
  assetsOf: record => imagesIn((record as { images?: unknown } | null)?.images),
})

// 受け手が受ける 1 通の形（受け口の引数）
const ReceivedLetterArgs = z.strictObject({
  title: OutboxLetterSchema.shape.title,
  body: OutboxLetterSchema.shape.body,
  images: LetterImagesSchema.optional(),
})

// 受け手のホストの郵便の受け口: そのホストの利用者が送った 1 通を、手紙の郵便にして郵便箱に入れる。
// 利用者が見ていなくても受ける（窓が無い間も・そのホストのプラグインメッセージを受けない間も）ので、ほかへは何も送らない
export const MAIL_RECEIVE = kit.defineAction({
  id: "mail-receive",
  title: "Receive mail",
  aiDescription:
    "Takes a letter that the user of a paired host wrote to the user into the mailbox (only from a letter that came; not done directly).",
  target: MAIL.id,
  receives: "messages",
  unattended: true,
  reads: () => READS_MAILBOX_KEYS(),
  args: ReceivedLetterArgs,
  run: (now, args, ctx) => {
    if (now !== "none") return null
    const added = mailAdded(ctx, {
      mail: MAIL_LETTER.id,
      from: "",
      sentAt: ctx.now,
      props: {
        title: args.title,
        body: args.body,
        ...(args.images?.length ? { images: args.images } : {}),
      } satisfies LetterProps,
    })
    return added && { next: added.next, others: added.others, result: {}, aiEditTickets: added.aiEditTickets }
  },
})

// 届かなかった結果: 送ったレターを、理由を添えて下書きに戻す（もう下書きなら何もしない）
export const LETTER_UNDELIVERED = kit.defineAction({
  id: "letter-undelivered",
  title: "Letter not delivered",
  aiDescription:
    "Puts back a letter that did not arrive into a draft, with the reason (only from an undelivered result).",
  target: OUTBOX_LETTER.id,
  receives: "undelivered",
  args: UNDELIVERED_ARGS,
  run: (now, args, ctx) =>
    now === "none" || now.state !== "sent"
      ? null
      : { next: { ...now, state: "draft" as const, writtenAt: ctx.now, undelivered: args.reason }, result: {} },
})

// 書いたレターを送る（利用者だけ）: on を省けば新しいレターを作り、下書きを on で指せば直して送る。送ったレターは送り直せない
export const LETTER_SEND = kit.defineAction({
  id: "letter-send",
  title: "Send letter",
  aiDescription:
    "Done by the user's screen to send a letter to the user of a paired host (only the user): addressee (the paired host's id), title, body and images (asset ids, up to " +
    LETTER_IMAGES_MAX +
    "). Without on.record it makes a new letter; with a draft in on.record it sends that draft as given. Returns the letter's id.",
  target: OUTBOX_LETTER.id,
  userOnly: true,
  args: z.strictObject({
    addressee: OutboxLetterSchema.shape.addressee,
    title: OutboxLetterSchema.shape.title,
    body: OutboxLetterSchema.shape.body,
    images: LetterImagesSchema.optional(),
  }),
  run: (now, args, ctx) => {
    if (now !== "none" && now.state !== "draft") return null
    const id = now === "none" ? ctx.newId() : now.id
    const images = args.images?.length ? args.images : undefined
    const next: OutboxLetter = {
      id,
      addressee: args.addressee,
      title: args.title,
      body: args.body,
      ...(images ? { images } : {}),
      state: "sent",
      writtenAt: ctx.now,
    }
    return {
      next,
      result: { letter: id },
      payloads: [
        {
          id: ctx.newId(),
          to: { receiver: MAIL_RECEIVE.id, hostId: args.addressee },
          args: { title: args.title, body: args.body, ...(images ? { images } : {}) },
          ...(images ? { assets: images } : {}),
          undelivered: { receiver: LETTER_UNDELIVERED.id, on: id },
        },
      ],
    }
  },
})

// レターを消す（利用者だけ）
export const LETTER_REMOVE = kit.defineAction({
  id: "letter-remove",
  title: "Remove letter",
  aiDescription: "Remove the letter named by on.record from the outbox (only the user).",
  target: OUTBOX_LETTER.id,
  userOnly: true,
  args: z.strictObject({}),
  run: now => (now === "none" ? null : { next: "removed" as const, result: {} }),
})
