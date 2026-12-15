// クローズリクエスト: AI が、自分のワークルームの今の作業（チケットなど）を閉じてよいかを利用者に尋ねる物。1 回尋ねるごとに 1 件で、
// 同じ書き込みでクローズリクエスト郵便が利用者に届く。利用者は郵便箱か参加者リストの行の［閉じて OK］で、作業の種類が名乗る閉じるアクション（closeWorkAction）を行う。
// 状態は、尋ねている（asking）・閉じた（closed）・取り下げた（withdrawn）。尋ねている物は、ワークルームの今の作業がそれでなくなったときに、
// 作業の種類が閉じたと答えれば（workClosed）閉じた、そうでなければ取り下げたにする（FOLLOW_CLOSE_REQUEST_SETTLED）。AI は自分で取り下げることもできる（close-request-withdraw）。
// 作業が閉じたことの管理者への知らせと、担当の AI の会話を空にする流れは、作業が替わったときの仕組み（work-change.ts）に乗る。
// クローズリクエストは郵便と同じだけ生きる: 利用者が郵便を消すか、郵便箱の上限で落ちた物は、そのワークルームが次に尋ねるときに同じ書き込みで消す（尋ねている物でも）
import { z } from "zod"
import { type Actor, NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import type { MessageKey } from "../../../core/catalog"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import type { ActionContext, AnyRecordRead, RecordRead } from "../../../core/def/action"
import type { FollowStepDef } from "../../../core/def/follow-step"
import { problem } from "../../../core/errors"
import { sameWorkKey, type WorkKey } from "../../../core/folders"
import { translate } from "../../../core/i18n/i18n"
import { idInText } from "../../../core/id-in-text"
import type { RecordReader } from "../../../core/record-source"
import { readerOf, sourceOf } from "../../../core/record-source"
import { NO_RECORD, REMOVED } from "../../../core/records"
import { kit } from "../kit"
import { recordPlaceKinds, SENT_BODY_MAX } from "../mail/mail"
import { MAIL, mailAdded, mailNumbered, type NewMail, readsMailSender, tourMailAdded } from "../mail/subject"
import { workroomWorkIn, workroomWorkReadsOf } from "../participant/activity"
import { TourAISchema } from "../participant/tour-ai"
import { workClosedIn, workClosedReadsOf } from "../participant/worker-book-follow"
import { WORK_KEY, WORKROOM, workroomIn } from "../participant/workroom"
import { lastMade, NOT_MADE, TourDataArgsSchema } from "../usage-tour/usage-tour"
import { indexKeyRowsIn } from "../utils/index-key-rows"
import { readerIn } from "../utils/record-readers"

declare module "../../../core/catalog" {
  interface SubjectExtras {
    // 作業のレコードの種類（workroomWorkSubjects に書かれた種類）が名乗る、その作業を閉じるアクションの id。
    // 対象はその種類（on.record に作業のレコード）で、引数は {}。クローズリクエストの［閉じて OK］が行う。無ければ、その種類の作業にはクローズリクエストを出せない
    closeWorkAction?: ActionId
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
  // 参加した AI に、そのワークルームが尋ねているクローズリクエストを添える
  aiJoinedWorkroomReads: [kit.name("close-request")],
  aiJoinedWorkroom: (workroom, read) => {
    const asking = read
      .find(kit.name("close-request"), [
        { key: "workroom", eq: workroom },
        { key: "state", eq: "asking" },
      ])
      .flatMap(r => {
        const request = CloseRequestSchema.safeParse(r).data
        return request ? [request.id] : []
      })
    return asking.length > 0
      ? `Your workroom's close request ${asking.map(idInText).join(", ")} is asking the user whether your current work may be closed.`
      : undefined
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
const closeRequestIn = (read: Pick<RecordReader, "record">, id: string): CloseRequest | undefined =>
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

// クローズリクエストを開くのに、アクター actor のワークルームについて読む物
function closeRequestReads(actor: Actor): readonly RecordRead[] {
  const room = workroomOfActor(actor)
  if (room === NO_WORKROOM) return []
  return [
    { subject: WORKROOM.id, id: room },
    { subject: CLOSE_REQUEST.id, where: [{ key: "workroom", eq: room }], keysOnly: true },
    ...readsMailSender(actor),
  ]
}

// 参加した AI に、参加を伝える文で先に伝える（aiJoinedHint）: 作業を閉じてよいかは、郵便や問いでなくクローズリクエストで聞く
const JOINED_HINT = `When you have finished your current work, ask the user whether it may be closed with ${kit.name("close-request-open")}, not with a mail (${kit.name("mail-send")}) or @matomezu/question:question-ask.`

export const CLOSE_REQUEST_OPEN = kit.defineAction({
  id: "close-request-open",
  aiJoinedHint: JOINED_HINT,
  aiDescription: `Ask the user whether your workroom's current work (such as your current ticket) may be closed, when you have finished it: the user gets a close request mail with title and body (what was done, in Markdown, up to ${SENT_BODY_MAX} characters; write longer things in your worker book), and can close the work with one press there or on your workroom's row of the participant list (do not send another mail asking it). When the user closes it, you are told your current work changed, as when the work is closed in another way. When you go on with the work instead (the user asked for more), withdraw it with close-request-withdraw. It is withdrawn by itself when the work stops being your current work without being closed. Returns the close request's id. Refused when your workroom has no current work, when its kind of work cannot be closed this way, and while your workroom has a close request asking.`,
  title: "Ask to close the current work",
  target: CLOSE_REQUEST.id,
  // 自分のワークルーム（今の作業の写し work）と、そのワークルームのクローズリクエスト（索引キーだけ）と、郵便を足すのに読む物（郵便箱の索引キーも）
  reads: (_args, actor) => closeRequestReads(actor),
  writes: [MAIL.id],
  args: z.strictObject({
    title: CloseRequestMailSchema.shape.title,
    body: z.string().max(SENT_BODY_MAX).optional(),
  }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this opens a new close request: leave on out" }
    const roomId = workroomOfActor(ctx.actor)
    if (roomId === NO_WORKROOM)
      return { declined: "you are not in a workroom: only an AI in a workroom asks to close its work" }
    return closeRequestOpened(ctx, roomId, args, mail => mailAdded(mailNumbered(ctx), mail))
  },
})

// ワークルーム roomId の今の作業について尋ねる、新しいクローズリクエストと郵便（開けなければ断りの文）。その AI からの郵便は addMail が足す
function closeRequestOpened(
  ctx: ActionContext,
  roomId: string,
  args: { title: string; body?: string | undefined },
  addMail: (mail: NewMail) => ReturnType<typeof mailAdded>,
) {
  const room = workroomIn(readerIn(ctx), roomId)
  if (room === NO_RECORD) return { declined: `your workroom ${idInText(roomId)} is not there` }
  if (!room.work) return { declined: "your workroom has no current work" }
  if (!closeWorkActionOf(ctx.catalog, room.work))
    return { declined: `your current work (a record of ${room.work.subject}) cannot be closed with a close request` }
  // 郵便が残っている物と、郵便の消えた物（消す）
  const mails = new Set(indexKeyRowsIn(ctx, MAIL.id).map(r => r.id))
  const requests = indexKeyRowsIn(ctx, CLOSE_REQUEST.id).map(r => ({
    id: r.id,
    state: r.keys.state,
    mail: r.keys.mail ?? "",
  }))
  const asking = requests.find(r => r.state === "asking" && mails.has(r.mail))
  if (asking)
    return {
      declined: `your workroom has close request ${idInText(asking.id)} asking: withdraw it first (close-request-withdraw) to ask again`,
    }
  const id = ctx.newId()
  // 郵便の行き先は、閉じてよいかを尋ねる作業のレコード（スクリーンが見せる種類のときだけ。見せない種類は、利用者が開けない）
  const work = room.work
  const mail = addMail({
    mail: CLOSE_REQUEST_MAIL.id,
    from: room.name,
    sentAt: ctx.now,
    ...(recordPlaceKinds(ctx.catalog).has(work.subject) ? { to: { kind: work.subject, id: work.id } } : {}),
    props: { request: id, title: args.title, body: args.body ?? "" } satisfies CloseRequestMailProps,
  })
  if ("declined" in mail) return mail
  const next: CloseRequest = {
    id,
    workroom: roomId,
    mail: mail.next.id,
    work: room.work,
    state: "asking",
    openedAt: ctx.now,
  }
  const gone = requests.filter(r => !mails.has(r.mail))
  return {
    next,
    others: [
      { subject: MAIL.id, id: mail.next.id, record: mail.next },
      ...gone.map(r => ({ subject: CLOSE_REQUEST.id, id: r.id, record: REMOVED })),
    ],
    result: { request: id },
  }
}

// 使い方のツアーで前に作った練習用の AI が、今の作業を閉じてよいかを尋ねる（クローズリクエスト郵便も届く）
export const TOUR_CLOSE_REQUEST_OPEN = kit.defineAction({
  id: "tour-close-request-open",
  title: "Ask to close the work of a tour",
  aiDescription:
    "Open the practice AI's close request for its current work, with its mail, in a usage tour. matomezu does it in the window only, and it is gone when the tour ends.",
  target: CLOSE_REQUEST.id,
  userOnly: true,
  windowOnly: true,
  writes: [MAIL.id],
  reads: ({ made }) => {
    const ai = lastMade(made, TourAISchema)
    return ai === NOT_MADE ? [] : closeRequestReads({ kind: "ai", workroom: { id: ai.workroom } })
  },
  args: TourDataArgsSchema,
  run: (now, { made }, ctx) => {
    if (now !== NO_RECORD) return { declined: "this opens a new close request: leave on out" }
    const ai = lastMade(made, TourAISchema)
    if (ai === NOT_MADE) return { declined: "the tour has made no practice AI yet" }
    const say = (key: MessageKey) => translate(ctx.catalog.messages, ctx.lang, key)
    const asked = { title: say(kit.message("Tour close request")), body: say(kit.message("Tour close request body")) }
    const opened = closeRequestOpened(ctx, ai.workroom, asked, mail => tourMailAdded(mailNumbered(ctx), ai, mail))
    if ("declined" in opened) return opened
    return { ...opened, result: { ...opened.result, mail: opened.next.mail } }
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
    if (now === NO_RECORD) return { declined: "name the close request to withdraw with on.record" }
    if (workroomOfActor(ctx.actor) !== now.workroom) return { declined: "only the AI that asked can withdraw it" }
    if (now.state !== "asking") return { declined: `the close request is already ${now.state}` }
    return { next: { ...now, state: "withdrawn" as const, settledAt: ctx.now }, result: {} }
  },
})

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
