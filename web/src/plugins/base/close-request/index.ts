// クローズリクエスト: AI が、自分のワークルームの今の作業（チケットなど）を閉じてよいかを利用者に尋ねる物。1 回尋ねるごとに 1 件で、
// 同じ書き込みでクローズリクエスト郵便が利用者に届く。利用者は郵便箱か参加者リストの行の［閉じて OK］で、作業の種類が名乗る閉じるアクション（closeWorkAction）を行う。
// 状態は、尋ねている（asking）・閉じた（closed）・取り下げた（withdrawn）。尋ねている物は、ワークルームの今の作業がそれでなくなったときに、
// 作業の種類が閉じたと答えれば（workClosed）閉じた、そうでなければ取り下げたにする（FOLLOW_CLOSE_REQUEST_SETTLED）。AI は自分で取り下げることもできる（close-request-withdraw）。
// 作業が閉じたことの管理者への知らせと、担当の AI の会話を空にする流れは、作業が替わったときの仕組み（work-change.ts）に乗る。
// クローズリクエストは郵便と同じだけ生きる: 利用者が郵便を消すか、郵便箱の上限で落ちた物は、そのワークルームが次に尋ねるときに同じ書き込みで消す（尋ねている物でも）
import { z } from "zod"
import { NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import type { AnyRecordRead, RecordRead } from "../../../core/def/action"
import type { FollowStepDef } from "../../../core/def/follow-step"
import { problem } from "../../../core/errors"
import { sameWorkKey, type WorkKey } from "../../../core/folders"
import type { RecordReader } from "../../../core/record-source"
import { readerOf, sourceOf } from "../../../core/record-source"
import { NO_RECORD } from "../../../core/records"
import { kit } from "../kit"
import { SENT_BODY_MAX } from "../mail/mail"
import { MAIL, mailAdded, mailNumbered, readsMailSender } from "../mail/subject"
import { narrowed, readerIn, workroomWorkIn, workroomWorkReadsOf } from "../participant/activity"
import { WORK_KEY, WORKROOM, workroomIn } from "../participant/workroom"
import { keyRowsIn } from "../utils/key-rows"

declare module "../../../core/catalog" {
  interface SubjectExtras {
    // 作業のレコードの種類（workroomWorkSubjects に書かれた種類）が名乗る、その作業を閉じるアクションの id（completesWork とは別。completesWork は閉じた変わりを見分ける）。
    // 対象はその種類（on.record に作業のレコード）で、引数は {}。クローズリクエストの［閉じて OK］が行う。無ければ、その種類の作業にはクローズリクエストを出せない
    closeWorkAction?: string
    // 作業のレコード record が閉じているか（クローズリクエストを、閉じた・取り下げたのどちらで終えるかに使う）。無ければ閉じていない。
    // read はレコードの読み口で、読めるのは workClosedReads に書いた種類だけ（ほかは none と空）
    workClosed?(record: unknown, read: RecordReader): boolean
    // workClosed が読む種類
    workClosedReads?: readonly string[]
  }
}

// 尋ねている・閉じた・取り下げた
const STATES = ["asking", "closed", "withdrawn"] as const

const CloseRequestSchema = z.strictObject({
  id: z.string().min(1),
  workroom: z.string().min(1), // 尋ねたワークルームの id
  mail: z.string().min(1), // 同じ書き込みで届けたクローズリクエスト郵便の id
  work: WORK_KEY, // 閉じてよいかを尋ねた作業のレコード（尋ねたときのワークルームの今の作業）
  state: z.enum(STATES),
  openedAt: z.string(),
  settledAt: z.string().optional(), // 閉じた・取り下げた時点
})
export type CloseRequest = z.output<typeof CloseRequestSchema>

export const CLOSE_REQUEST = kit.defineSubject({
  id: "close-request",
  title: "Close request",
  aiDescription:
    "Your asking the user whether your workroom's current work (such as your current ticket) may be closed, one for each time you ask (open one with close-request-open): state is asking, closed (the work was closed) or withdrawn (the work stopped being your current work without being closed, or you withdrew it). You cannot read it: you use its id (from close-request-open) to withdraw it.",
  record: CloseRequestSchema,
  refers: r => [{ subject: WORKROOM.id, id: r.workroom }],
  keys: {
    workroom: { type: "text", of: r => r.workroom },
    state: { type: "text", of: r => r.state },
    mail: { type: "text", of: r => r.mail },
  },
})

const CloseRequestMailSchema = z.strictObject({
  request: z.string().min(1), // クローズリクエストの id
  title: z.string().trim().min(1).max(80), // 題（AI が書いた）
  body: z.string().max(4000), // 本文（AI が書いた、済んだ事。空でもよい）
})
export type CloseRequestMailProps = z.output<typeof CloseRequestMailSchema>

// 郵便 props のクローズリクエスト郵便の中身（形が合わなければ undefined）
export const closeRequestMailOf = (props: unknown): CloseRequestMailProps | undefined =>
  CloseRequestMailSchema.safeParse(props).data

// 読み口 read の、id のクローズリクエスト（無い・形が合わなければ undefined）
export const closeRequestIn = (read: Pick<RecordReader, "record">, id: string): CloseRequest | undefined =>
  CLOSE_REQUEST.record.safeParse(read.record(CLOSE_REQUEST.id, id)).data

export const CLOSE_REQUEST_MAIL = kit.defineMail({
  id: "close-request-mail",
  title: "Mail close request",
  aiDescription:
    "A close request mail: it comes to the user by itself when you open a close request (close-request-open). You do not send it.",
  props: CloseRequestMailSchema,
  aiBrief: (p: CloseRequestMailProps) => p.title,
  shown: {
    title: (p: CloseRequestMailProps) => p.title,
    body: (p: CloseRequestMailProps) => p.body,
  },
  // クローズリクエストが尋ねている間は、利用者の答え（閉じて OK）を待つ
  awaitsUserReads: [CLOSE_REQUEST.id],
  awaitsUser: (mail, read) => {
    const p = closeRequestMailOf(mail.props)
    return p !== undefined && closeRequestIn(read, p.request)?.state === "asking"
  },
})

// closeWorkAction を名乗る種類が、機能台帳に在ってその種類を宛先にするアクションを名乗り、workClosed も持つか
// （無ければ［閉じて OK］が行えないか、閉じてもいつも取り下げたで終わる）
export const CLOSE_WORK_CHECK: CatalogCheckDef = catalog =>
  [...catalog.subjects.values()].flatMap(s =>
    s.closeWorkAction === undefined ||
    (catalog.actions.get(s.closeWorkAction)?.target === s.id && s.workClosed !== undefined)
      ? []
      : [problem("E138", { id: s.id, ref: s.closeWorkAction })],
  )

// ワークルームの今の作業 work の種類が名乗る、閉じるアクションの id（名乗らなければ undefined）
export const closeWorkActionOf = (catalog: CoreCatalog, work: WorkKey): string | undefined =>
  catalog.subjects.get(work.subject)?.closeWorkAction

export const CLOSE_REQUEST_OPEN = kit.defineAction({
  id: "close-request-open",
  aiDescription: `Ask the user whether your workroom's current work (such as your current ticket) may be closed, when you have finished it: the user gets a close request mail with title and body (what was done, up to ${SENT_BODY_MAX} characters; write longer things in your worker book), and can close the work with one press there or on your workroom's row of the participant list (do not send another mail asking it). When the user closes it, you are told your current work changed, as when the work is closed in another way. When you go on with the work instead (the user asked for more), withdraw it with close-request-withdraw. It is withdrawn by itself when the work stops being your current work without being closed. Returns the close request's id. Refused when your workroom has no current work, when its kind of work cannot be closed this way, and while your workroom has a close request asking.`,
  title: "Ask to close the current work",
  target: CLOSE_REQUEST.id,
  // 自分のワークルーム（今の作業の写し work）と、そのワークルームのクローズリクエスト（索引キーだけ）と、郵便を足すのに読む物（郵便箱の索引キーも）
  reads: (_args, actor) => {
    const room = workroomOfActor(actor)
    if (room === NO_WORKROOM) return []
    return [
      { subject: WORKROOM.id, id: room },
      { subject: CLOSE_REQUEST.id, where: [{ key: "workroom", eq: room }], keysOnly: true },
      ...readsMailSender(actor),
    ]
  },
  writes: [MAIL.id],
  args: z.strictObject({
    title: CloseRequestMailSchema.shape.title,
    body: z.string().max(SENT_BODY_MAX).optional(),
  }),
  run: (now, args, ctx) => {
    if (now !== "none") return null
    const roomId = workroomOfActor(ctx.actor)
    if (roomId === NO_WORKROOM) return null
    const room = workroomIn(readerIn(ctx), roomId)
    if (!room) return null
    if (!room.work) return { declined: "your workroom has no current work" }
    if (!closeWorkActionOf(ctx.catalog, room.work))
      return { declined: `your current work (a record of ${room.work.subject}) cannot be closed with a close request` }
    // 郵便が残っている物と、郵便の消えた物（消す）
    const mails = new Set(keyRowsIn(ctx, MAIL.id).map(r => r.id))
    const requests = keyRowsIn(ctx, CLOSE_REQUEST.id).map(r => ({
      id: r.id,
      state: r.keys.state,
      mail: r.keys.mail ?? "",
    }))
    const asking = requests.find(r => r.state === "asking" && mails.has(r.mail))
    if (asking)
      return {
        declined: `your workroom has close request ${asking.id} asking: withdraw it first (close-request-withdraw) to ask again`,
      }
    const id = ctx.newId()
    const mail = mailAdded(mailNumbered(ctx), {
      mail: CLOSE_REQUEST_MAIL.id,
      from: room.name,
      sentAt: ctx.now,
      props: { request: id, title: args.title, body: args.body ?? "" } satisfies CloseRequestMailProps,
    })
    if (!mail) return null
    const next: CloseRequest = {
      id,
      workroom: roomId,
      mail: mail.next.id,
      work: room.work,
      state: "asking",
      openedAt: ctx.now,
    }
    const dropped = new Set(mail.others.map(m => m.id))
    const gone = requests.filter(r => !mails.has(r.mail) || dropped.has(r.mail))
    return {
      next,
      others: [
        { subject: MAIL.id, id: mail.next.id, record: mail.next },
        ...mail.others.map(m => ({ subject: MAIL.id, ...m })),
        ...gone.map(r => ({ subject: CLOSE_REQUEST.id, id: r.id, record: "removed" as const })),
      ],
      result: { request: id },
      aiEditTickets: mail.aiEditTickets,
    }
  },
})

export const CLOSE_REQUEST_WITHDRAW = kit.defineAction({
  id: "close-request-withdraw",
  aiDescription:
    "Withdraw a close request you opened (on.record, the id close-request-open returned), such as when the user asked for more and you go on with the work. Refused when it is already closed or withdrawn.",
  title: "Withdraw a close request",
  target: CLOSE_REQUEST.id,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return null
    if (workroomOfActor(ctx.actor) !== now.workroom) return { declined: "only the AI that asked can withdraw it" }
    if (now.state !== "asking") return { declined: `the close request is already ${now.state}` }
    return { next: { ...now, state: "withdrawn" as const, settledAt: ctx.now }, result: {} }
  },
})

// 機能台帳 catalog で、作業のレコードが閉じているかを答えるのに読む種類（workClosed を持つ種類と、その workClosedReads）
const workClosedReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([...catalog.subjects.values()].flatMap(s => (s.workClosed ? [s.id, ...(s.workClosedReads ?? [])] : []))),
]

// 読み口 read から、作業のレコード key が閉じているか（種類が workClosed を持たない・レコードが無ければ閉じていない）
function workClosedIn(catalog: CoreCatalog, read: RecordReader, key: WorkKey): boolean {
  const def = catalog.subjects.get(key.subject)
  if (!def?.workClosed) return false
  const record = read.record(key.subject, key.id)
  return record !== NO_RECORD && def.workClosed(record, narrowed(read, def.workClosedReads ?? []))
}

// ワークルームの作業が替わったら、同じ書き込みで、そのワークルームの尋ねているクローズリクエストのうち、今の作業でなくなった物を終える:
// 作業の種類が閉じたと答えれば閉じた、そうでなければ取り下げた
export const FOLLOW_CLOSE_REQUEST_SETTLED: FollowStepDef = {
  watches: { having: "workroomWork" },
  writes: [CLOSE_REQUEST.id],
  reads: (_change, catalog) =>
    [
      { subject: CLOSE_REQUEST.id, where: [{ key: "state", eq: "asking" }] },
      ...[...new Set([...workroomWorkReadsOf(catalog), ...workClosedReadsOf(catalog)])].map(
        (subject): AnyRecordRead => ({ subject, where: [] }),
      ),
    ] as readonly RecordRead[],
  follow: (_change, ctx) => {
    const read = readerOf(ctx.catalog, sourceOf(ctx.records), [
      CLOSE_REQUEST.id,
      ...workroomWorkReadsOf(ctx.catalog),
      ...workClosedReadsOf(ctx.catalog),
    ])
    const records = read.find(CLOSE_REQUEST.id, [{ key: "state", eq: "asking" }]).flatMap(found => {
      const request = CLOSE_REQUEST.record.safeParse(found)
      if (!request.success) return []
      const now = workroomWorkIn(ctx.catalog, read, request.data.workroom)
      if (now === "unknown" || (now.kind === "working" && sameWorkKey(now.key, request.data.work))) return []
      const state = workClosedIn(ctx.catalog, read, request.data.work) ? ("closed" as const) : ("withdrawn" as const)
      return [
        { subject: CLOSE_REQUEST.id, id: request.data.id, record: { ...request.data, state, settledAt: ctx.now } },
      ]
    })
    return { records }
  },
}
