// 送信箱: 利用者がペアリングしたホストの利用者（受け手）へ書いたレターのレコードの種類と、送る・受ける・届かなかった・消すのアクション。
// 送ると、受け手のホストの郵便を受けるレシーバー（mail-receive。留守受けレシーバー）へ 1 通を送り、画像は封筒に添えて受け手のホストが取る。
// 届かなかったら（つながらない・断られた など、どの理由でも）、レターを下書きに戻して理由を残す。届いた事は知らせが無いので、送ったままを届いたとみなす。
// 送ったレターは OUTBOX_SENT_MAX 通まで（超えたら古い物から消す）。下書きは消さない。下書きは受け手と題が無くてもよい（書くダイアログを閉じたときの中身）

import { z } from "zod"
import type { ActionContext } from "../../../core/def/action"
import { UNDELIVERED_ARGS } from "../../../core/def/payload"
import { idInText } from "../../../core/id-in-text"
import { kit } from "../kit"
import { indexKeyRowsIn } from "../utils/index-key-rows"
import { LetterImagesSchema, type LetterProps, MAIL_LETTER } from "./actions"
import { imagesIn } from "./image-ids"
import { LETTER_BODY_MAX, LETTER_IMAGES_MAX, LETTER_TITLE_MAX } from "./mail"
import { MAIL, mailAdded, READS_MAILBOX_KEYS } from "./subject"

// 送信箱に残す、送ったレターの数
export const OUTBOX_SENT_MAX = 200

// レターの状態: 下書き（まだ送っていない・届かなかった）と、送った
const OUTBOX_LETTER_STATES = ["draft", "sent"] as const

const OutboxLetterSchema = z.object({
  id: z.string().min(1),
  addressee: z.string().min(1).optional(), // 受け手のペアリングしたホストの id（下書きでは無いこともある）
  title: z.string().trim().max(LETTER_TITLE_MAX), // 下書きでは空のこともある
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
    "A letter the user wrote to the user of a paired host (addressee: that host's id): title, body, images (asset ids), state (draft: not sent, or it did not arrive, with undelivered telling why; a draft may have no addressee or title yet; sent) and writtenAt. The outbox keeps the newest " +
    OUTBOX_SENT_MAX +
    " sent letters (drafts are kept).",
  record: OutboxLetterSchema,
  keys: {
    state: { type: "text", of: l => l.state },
    writtenAt: { type: "text", of: l => l.writtenAt },
  },
  aiList: { order: { key: "writtenAt", dir: "desc" }, limit: 20 },
  aiBrief: l => l.title,
  aiRow: l => ({
    ...(l.addressee ? { addressee: l.addressee } : {}),
    state: l.state,
    writtenAt: l.writtenAt,
    images: l.images?.length ?? 0,
    ...(l.undelivered ? { undelivered: l.undelivered } : {}),
  }),
  // 添えた画像は、レターがある間は消さない（下書きを送り直すときと、受け手のホストが取りに来るときに使う）
  assetsOf: record => imagesIn((record as { images?: unknown } | null)?.images),
})

// 受け手が受ける 1 通の形（郵便を受けるレシーバーの引数）
const SENT_TITLE = z.string().trim().min(1).max(LETTER_TITLE_MAX)
const ReceivedLetterArgs = z.strictObject({
  title: SENT_TITLE,
  body: OutboxLetterSchema.shape.body,
  images: LetterImagesSchema.optional(),
})

// 受け手のホストの郵便を受けるレシーバー: そのホストの利用者が送った 1 通を、手紙の郵便にして郵便箱に入れる。
// 留守受けレシーバー（窓が無い間も・そのホストのプラグインメッセージを許可していなくても行う）なので、ほかへは何も送らない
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
    if (now !== "none") return { declined: "this takes a new mail into the mailbox: leave on out" }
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
    if ("declined" in added) return added
    return { next: added.next, others: added.others, result: {}, aiEditTickets: added.aiEditTickets }
  },
})

// 届かなかった結果: 送ったレターを、理由を添えて下書きに戻す（もう下書きなら何もしない）
export const OUTBOX_LETTER_UNDELIVERED = kit.defineAction({
  id: "outbox-letter-undelivered",
  title: "Letter not delivered",
  aiDescription:
    "Puts back a letter that did not arrive into a draft, with the reason (only from an undelivered result).",
  target: OUTBOX_LETTER.id,
  receives: "undelivered",
  args: UNDELIVERED_ARGS,
  run: (now, args, ctx) =>
    now === "none"
      ? { declined: "name the letter that was not delivered with on.record" }
      : now.state !== "sent"
        ? { declined: `the letter ${idInText(now.id)} is a draft, not sent` }
        : { next: { ...now, state: "draft" as const, writtenAt: ctx.now, undelivered: args.reason }, result: {} },
})

// 書いたレターを送る（利用者だけ）: on を省けば新しいレターを作り、下書きを on で指せば直して送る。送ったレターは送り直せない
export const OUTBOX_LETTER_SEND = kit.defineAction({
  id: "outbox-letter-send",
  title: "Send letter",
  aiDescription:
    "Done by the user's screen to send a letter to the user of a paired host (only the user): addressee (the paired host's id), title, body and images (asset ids, up to " +
    LETTER_IMAGES_MAX +
    "). Without on.record it makes a new letter; with a draft in on.record it sends that draft as given. Returns the letter's id.",
  target: OUTBOX_LETTER.id,
  userOnly: true,
  reads: () => [{ subject: OUTBOX_LETTER.id, where: [], keysOnly: true as const }],
  args: z.strictObject({
    addressee: z.string().min(1),
    title: SENT_TITLE,
    body: OutboxLetterSchema.shape.body,
    images: LetterImagesSchema.optional(),
  }),
  run: (now, args, ctx) => {
    if (now !== "none" && now.state !== "draft")
      return {
        declined: `the letter ${idInText(now.id)} was sent already: name a draft with on.record, or leave on out`,
      }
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
      others: sentOverLimit(ctx, id).map(gone => ({ id: gone, record: "removed" as const })),
      result: { letter: id },
      payloads: [
        {
          id: ctx.newId(),
          to: { receiver: MAIL_RECEIVE.id, hostId: args.addressee },
          args: { title: args.title, body: args.body, ...(images ? { images } : {}) },
          ...(images ? { assets: images } : {}),
          undelivered: { receiver: OUTBOX_LETTER_UNDELIVERED.id, on: id },
        },
      ],
    }
  },
})

// 送ったレターを 1 通足すと OUTBOX_SENT_MAX 通を超える分の、古い送ったレターの id（足すレター adding を除く）
function sentOverLimit(ctx: Pick<ActionContext, "keys">, adding: string): readonly string[] {
  const sent = indexKeyRowsIn(ctx, OUTBOX_LETTER.id)
    .filter(l => l.id !== adding && l.keys.state === "sent")
    .sort((a, b) => String(a.keys.writtenAt).localeCompare(String(b.keys.writtenAt)))
  return sent.slice(0, Math.max(0, sent.length + 1 - OUTBOX_SENT_MAX)).map(l => l.id)
}

// 書きかけのレターを下書きに入れる（利用者だけ。書くダイアログを閉じたとき）: on を省けば新しい下書きを作り、下書きを on で指せば書き換える。送ったレターは書き換えない
export const OUTBOX_LETTER_KEEP = kit.defineAction({
  id: "outbox-letter-keep",
  title: "Keep letter as draft",
  aiDescription:
    "Done by the user's screen to keep a letter being written as a draft in the outbox (only the user): addressee (optional), title (may be empty), body and images. Without on.record it makes a new draft; with a draft in on.record it changes that draft. Returns the letter's id.",
  target: OUTBOX_LETTER.id,
  userOnly: true,
  args: z.strictObject({
    addressee: OutboxLetterSchema.shape.addressee,
    title: OutboxLetterSchema.shape.title,
    body: OutboxLetterSchema.shape.body,
    images: LetterImagesSchema.optional(),
  }),
  run: (now, args, ctx) => {
    if (now !== "none" && now.state !== "draft")
      return {
        declined: `the letter ${idInText(now.id)} was sent already: name a draft with on.record, or leave on out`,
      }
    const id = now === "none" ? ctx.newId() : now.id
    const next: OutboxLetter = {
      id,
      ...(args.addressee ? { addressee: args.addressee } : {}),
      title: args.title,
      body: args.body,
      ...(args.images?.length ? { images: args.images } : {}),
      state: "draft",
      writtenAt: ctx.now,
    }
    return { next, result: { letter: id } }
  },
})

// レターを消す（利用者だけ）
export const OUTBOX_LETTER_REMOVE = kit.defineAction({
  id: "outbox-letter-remove",
  title: "Remove letter",
  aiDescription: "Remove the letter named by on.record from the outbox (only the user).",
  target: OUTBOX_LETTER.id,
  userOnly: true,
  args: z.strictObject({}),
  run: now =>
    now === "none"
      ? { declined: "name the letter to remove with on.record" }
      : { next: "removed" as const, result: {} },
})
