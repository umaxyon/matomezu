// クローズリクエスト: AI が、自分のワークルームの今の作業（チケットなど）を閉じてよいかを利用者に尋ねる物。1 回尋ねるごとに 1 件で、
// 同じ書き込みでクローズリクエスト郵便が利用者に届く。利用者は郵便箱か参加者リストの行の［閉じて OK］で、作業の種類が名乗る閉じるアクション（closeWorkAction）を行う。
// 状態は、尋ねている（asking）・OK 済み（okayed）・閉じた（closed）・取り下げた（withdrawn）。尋ねている物と OK 済みの物は、ワークルームの今の作業がそれでなくなったときに、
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
import {
  MAIL,
  mailAdded,
  mailNumbered,
  type NewMail,
  readsMailSender,
  tourMailAdded,
  workroomNameIn,
} from "../mail/subject"
import { workroomWorkIn, workroomWorkReadsOf } from "../participant/activity"
import { TourAISchema } from "../participant/tour-ai"
import { workClosedIn, workClosedReadsOf } from "../participant/worker-book-follow"
import { WORK_KEY, WORKROOM, workroomIn } from "../participant/workroom"
import { lastMade, NOT_MADE, TourDataArgsSchema } from "../usage-tour/usage-tour"
import { indexKeyRowsIn } from "../utils/index-key-rows"
import { readerIn } from "../utils/record-readers"
import { AFTER_OK, type AfterOk, type CloseRequestRules, closeRequestRulesIn, closeRequestRulesReadsOf } from "./rules"

declare module "../../../core/catalog" {
  interface SubjectExtras {
    // 作業のレコードの種類（workroomWorkSubjects に書かれた種類）が名乗る、その作業を閉じるアクションの id。
    // 対象はその種類（on.record に作業のレコード）で、引数は {}。クローズリクエストの［閉じて OK］が行う。無ければ、その種類の作業にはクローズリクエストを出せない
    closeWorkAction?: ActionId
  }
}

// 尋ねている・OK 済み（OK のあとが閉じる以外で、利用者が OK を押し、作業はまだ閉じていない）・閉じた・取り下げた
const STATES = ["asking", "okayed", "closed", "withdrawn"] as const
// 確かめた事・確かめていない事の 1 行と、並びの数の上限
const REPORT_LINE = z.string().trim().min(1).max(200)
const REPORT_LINES = z.array(REPORT_LINE).max(20)
// 取り下げた理由の長さの上限
const REASON_MAX = 300

const CloseRequestSchema = z.strictObject({
  id: z.string().min(1),
  workroom: z.string().min(1), // 尋ねたワークルームの id
  mail: z.string().min(1), // 同じ書き込みで届けたクローズリクエスト郵便の id
  work: WORK_KEY, // 閉じてよいかを尋ねた作業のレコード（尋ねたときのワークルームの今の作業）
  state: z.enum(STATES),
  afterOk: z.enum(AFTER_OK).optional(), // OK のあと（無ければ閉じる）
  openedAt: z.string(),
  okayedAt: z.string().optional(), // OK を押された時点
  settledAt: z.string().optional(), // 閉じた・取り下げた時点
  reason: z.string().max(REASON_MAX).optional(), // AI が取り下げた理由（取り込めなかったなど）
  revise: z.string().max(1000).optional(), // 利用者が、OK の代わりに頼んだ直し（取り下げた）
})
export type CloseRequest = z.output<typeof CloseRequestSchema>

export const CLOSE_REQUEST = kit.defineSubject({
  id: "close-request",
  title: "Close request",
  aiDescription:
    "Your asking the user whether your workroom's current work (such as your current ticket) may be closed, one for each time you ask (open one with close-request-open): state is asking, okayed (the user pressed OK, and you deliver the work and then close it or ask again, as afterOk tells), closed (the work was closed) or withdrawn (the work stopped being your current work without being closed, or you withdrew it). You cannot read it: you use its id (from close-request-open) to withdraw it.",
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
    const live = (state: "asking" | "okayed") =>
      read
        .find(kit.name("close-request"), [
          { key: "workroom", eq: workroom },
          { key: "state", eq: state },
        ])
        .flatMap(r => {
          const request = CloseRequestSchema.safeParse(r).data
          return request ? [request] : []
        })
    const asking = live("asking")
    const okayed = live("okayed")
    const lines = [
      ...(asking.length > 0
        ? [
            `Your workroom's close request ${asking.map(r => idInText(r.id)).join(", ")} is asking the user whether your current work may be closed.`,
          ]
        : []),
      ...okayed.map(r => okayedText(r.id, r.afterOk ?? "close")),
    ]
    return lines.length > 0 ? lines.join(" ") : undefined
  },
})

const CloseRequestMailSchema = z.strictObject({
  request: z.string().min(1), // クローズリクエストの id
  title: z.string().trim().min(1).max(80), // 題（AI が書いた）
  body: z.string().max(4000), // 本文（AI が書いた、済んだ事。空でもよい）
  checked: REPORT_LINES.optional(), // 確かめた事（AI が書いた）
  unchecked: REPORT_LINES.optional(), // 確かめていない事（AI が書いた）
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
    "It comes to the user by itself when you open a close request (close-request-open). You do not send it.",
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
// （OK 済みの物は全部、ほかのワークルームの物も: OK は作業に付く）
function closeRequestReads(actor: Actor): readonly RecordRead[] {
  const room = workroomOfActor(actor)
  if (room === NO_WORKROOM) return []
  return [
    { subject: WORKROOM.id, id: room },
    { subject: CLOSE_REQUEST.id, where: [{ key: "workroom", eq: room }], keysOnly: true },
    ...READS_OKAYED_CLOSE_REQUESTS(),
    ...readsMailSender(actor),
  ]
}

// クローズリクエストの決まりを答えるのに読む物（機能台帳 catalog の、答える種類が読む種類の全部）
const rulesReads = (catalog: CoreCatalog): readonly RecordRead[] =>
  closeRequestRulesReadsOf(catalog).map((subject): AnyRecordRead => ({ subject, where: [] })) as readonly RecordRead[]

// OK 済みのクローズリクエスト（どのワークルームの物も）を読む宣言。読んだ物は okayedReaderIn で okayedToClose に渡す
export const READS_OKAYED_CLOSE_REQUESTS = (): RecordRead[] => [
  { subject: CLOSE_REQUEST.id, where: [{ key: "state", eq: "okayed" }] },
]

// アクションが READS_OKAYED_CLOSE_REQUESTS で読んだ物（ctx.records）の読み口。レコードが対象のアクションは ctx.find を持たないので、読んだ物から答える
export const okayedReaderIn = (ctx: Pick<ActionContext, "records">): Pick<RecordReader, "find"> => ({
  find: subject => Object.values(ctx.records?.[subject] ?? {}),
})

// 読み口 read の、作業 work の OK 済みのクローズリクエスト（どのワークルームの物も）
const okayedFor = (read: Pick<RecordReader, "find">, work: WorkKey): CloseRequest[] =>
  read.find(CLOSE_REQUEST.id, [{ key: "state", eq: "okayed" }]).flatMap(r => {
    const request = CLOSE_REQUEST.record.safeParse(r).data
    return request && request.state === "okayed" && sameWorkKey(request.work, work) ? [request] : []
  })

// 読み口 read に、作業 work を AI が閉じてよい利用者の OK（AI が閉じるの OK 済み）が在るか
export const okayedToClose = (read: Pick<RecordReader, "find">, work: WorkKey): boolean =>
  okayedFor(read, work).some(r => r.afterOk === "ai-closes")

// OK 済みのクローズリクエスト id について、AI に伝える文（closeAction は作業を閉じるアクションの id。分からなければ undefined）
function okayedText(id: string, afterOk: AfterOk, closeAction?: string): string {
  const close = closeAction ? `close it with ${closeAction}` : "close it with the action that closes it"
  const then = afterOk === "ask-again" ? `ask the user again with ${kit.name("close-request-open")}` : close
  return `The user pressed OK on your close request ${idInText(id)}: deliver your current work as your project's workflow tells (such as merging it, or opening a pull request), then ${then}. If you cannot deliver it, withdraw the close request with ${kit.name("close-request-withdraw")} and its reason.`
}

// 参加した AI に、参加を伝える文で先に伝える（aiJoinedHint）: 作業を閉じてよいかは、郵便や問いでなくクローズリクエストで聞く
const JOINED_HINT = `Follow the workflow for delivery approval. When it calls for asking whether your work may be closed, use ${kit.name("close-request-open")}, not a mail (${kit.name("mail-send")}) or @matomezu/question:question-ask.`

export const CLOSE_REQUEST_OPEN = kit.defineAction({
  id: "close-request-open",
  aiJoinedHint: JOINED_HINT,
  aiDescription: `Ask the user whether your workroom's current work (such as your current ticket) may be closed, when you have finished it: the user gets a close request mail with title and body (what was done, in Markdown, up to ${SENT_BODY_MAX} characters; write longer things in your worker book), and can close the work with one press there or on your workroom's row of the participant list (do not send another mail asking it). When the user closes it, you are told your current work changed, as when the work is closed in another way. When you go on with the work instead (the user asked for more), withdraw it with close-request-withdraw. It is withdrawn by itself when the work stops being your current work without being closed. The work's plugins (such as the project's workflow) may ask for more: then the user's button is OK instead of closing, and you are told to deliver the work and then close it (or ask again); give checked and unchecked (what you checked and what you did not, each a list of short lines) when they ask for them. The user may ask for changes instead: the close request is withdrawn and you are told what to change. Returns the close request's id. For pre-delivery review use @matomezu/question:question-ask with review and wait for approval. If no changes are needed, give delivery {kind:"no-changes"}. If delivery already happened without a recorded review, verify it and give delivery {kind:"delivered", target, evidence}. Both require the result in body and ask only to close. Never use delivery for pending changes. Refused if required approval is missing for pending changes or only pre-delivery approval was needed and already given, when your workroom has no current work, when its kind of work cannot be closed this way, while your workroom has a close request asking, and while the user's OK for the work waits for you to close it.`,
  title: "Ask to close the current work",
  target: CLOSE_REQUEST.id,
  // 自分のワークルーム（今の作業の写し work）と、そのワークルームのクローズリクエスト（索引キーだけ）と、郵便を足すのに読む物（郵便箱の索引キーも）
  reads: (_args, actor, _on, catalog) => [...closeRequestReads(actor), ...rulesReads(catalog)],
  writes: [MAIL.id],
  args: z.strictObject({
    title: CloseRequestMailSchema.shape.title,
    body: z.string().max(SENT_BODY_MAX).optional(),
    delivery: z
      .discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("no-changes") }),
        z.strictObject({ kind: z.literal("delivered"), target: REPORT_LINE, evidence: REPORT_LINE }),
      ])
      .optional(),
    checked: REPORT_LINES.optional(),
    unchecked: REPORT_LINES.optional(),
  }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this opens a new close request: leave on out" }
    const roomId = workroomOfActor(ctx.actor)
    if (roomId === NO_WORKROOM)
      return { declined: "you are not in a workroom: only an AI in a workroom asks to close its work" }
    const { delivery, ...report } = args
    if (delivery) {
      if (!report.body?.trim()) return { declined: "give the result in body" }
      // 参加者リストの吹き出しには本文が出ないので、何を確認するかは題にも残す
      const reason =
        delivery.kind === "no-changes" ? kit.message("No changes to deliver") : kit.message("Already delivered")
      report.title = `${translate(ctx.catalog.messages, ctx.lang, reason)} · ${report.title}`
      if (!CloseRequestMailSchema.shape.title.safeParse(report.title).success)
        return { declined: "shorten the title to fit the delivery status" }
      if (delivery.kind === "delivered") report.body += `\n\n${delivery.target} — ${delivery.evidence}`
    }
    return closeRequestOpened(
      ctx,
      roomId,
      report,
      mail => mailAdded(mailNumbered(ctx), mail),
      work => closeRequestRulesIn(ctx.catalog, readerIn(ctx), roomId, work, delivery?.kind),
    )
  },
})

// ワークルーム roomId の今の作業について尋ねる、新しいクローズリクエストと郵便（開けなければ断りの文）。その AI からの郵便は addMail が足す
// rulesOf は、作業についての決まり（渡さなければ、閉じる・申告は要らない）
function closeRequestOpened(
  ctx: ActionContext,
  roomId: string,
  args: {
    title: string
    body?: string | undefined
    checked?: readonly string[] | undefined
    unchecked?: readonly string[] | undefined
  },
  addMail: (mail: NewMail) => ReturnType<typeof mailAdded>,
  rulesOf?: (work: WorkKey) => CloseRequestRules,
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
  // OK 済みの物: AI が閉じる物があれば、尋ね直さずに取り込んで閉じる。もう一度尋ねる物があれば、これが 2 回目（OK で閉じる）
  const okayed = okayedFor(okayedReaderIn(ctx), room.work)
  const toClose = okayed.find(r => r.afterOk === "ai-closes")
  if (toClose)
    return {
      declined: `the user already pressed OK on close request ${idInText(toClose.id)}: deliver your current work and close it, or withdraw that close request (close-request-withdraw) with its reason`,
    }
  const rules = rulesOf?.(room.work) ?? { afterOk: "close" as const, asksChecks: false }
  const again = okayed.some(r => r.afterOk === "ask-again")
  const afterOk: AfterOk = again ? "close" : rules.afterOk
  if (rules.refusal !== undefined) return { declined: rules.refusal }
  if (rules.deliveryRequired && !again) return { declined: rules.deliveryRequired }
  if (rules.asksChecks && (args.checked === undefined || args.unchecked === undefined))
    return {
      declined:
        "your project's workflow asks you to tell what you checked and what you did not: give checked and unchecked (each a list of short lines, an empty list if there is none), and ask again",
    }
  const id = ctx.newId()
  // 郵便の行き先は、閉じてよいかを尋ねる作業のレコード（スクリーンが見せる種類のときだけ。見せない種類は、利用者が開けない）
  const work = room.work
  const mail = addMail({
    mail: CLOSE_REQUEST_MAIL.id,
    from: room.name,
    sentAt: ctx.now,
    ...(recordPlaceKinds(ctx.catalog).has(work.subject) ? { to: { kind: work.subject, id: work.id } } : {}),
    props: {
      request: id,
      title: args.title,
      body: args.body ?? "",
      ...(args.checked ? { checked: [...args.checked] } : {}),
      ...(args.unchecked ? { unchecked: [...args.unchecked] } : {}),
    } satisfies CloseRequestMailProps,
  })
  if ("declined" in mail) return mail
  const next: CloseRequest = {
    id,
    workroom: roomId,
    mail: mail.next.id,
    work: room.work,
    state: "asking",
    ...(afterOk === "close" ? {} : { afterOk }),
    openedAt: ctx.now,
  }
  // OK 済みの物は、郵便が消えても残す（AI が取り込み終えるまで、OK が要る）
  const gone = requests.filter(r => !mails.has(r.mail) && r.state !== "okayed")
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
  aiDescription: `Withdraw a close request you opened (on.record, the id close-request-open returned), such as when the user asked for more and you go on with the work, or when you could not deliver the work after the user pressed OK: then give reason (up to ${REASON_MAX} characters; the user reads it on the mail). Withdrawing the second close request of a work also withdraws the OK the user gave to the first. Refused when it is already closed or withdrawn.`,
  title: "Withdraw a close request",
  target: CLOSE_REQUEST.id,
  reads: () => [{ subject: CLOSE_REQUEST.id, where: [{ key: "state", eq: "okayed" }] }],
  args: z.strictObject({ reason: z.string().trim().min(1).max(REASON_MAX).optional() }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the close request to withdraw with on.record" }
    if (workroomOfActor(ctx.actor) !== now.workroom) return { declined: "only the AI that asked can withdraw it" }
    if (now.state !== "asking" && now.state !== "okayed")
      return { declined: `the close request is already ${now.state}` }
    if (now.state === "okayed" && !args.reason)
      return { declined: "the user pressed OK on it: give reason, telling why you could not deliver the work" }
    const withdrawn = (r: CloseRequest): CloseRequest => ({
      ...r,
      state: "withdrawn",
      settledAt: ctx.now,
      ...(args.reason ? { reason: args.reason } : {}),
    })
    // 2 回目を取り下げたら、同じ作業の 1 回目の OK も取り下げる（1 回目からやり直す）
    const first = now.state === "asking" ? okayedFor(okayedReaderIn(ctx), now.work).filter(r => r.id !== now.id) : []
    return {
      next: withdrawn(now),
      others: first.map(r => ({ subject: CLOSE_REQUEST.id, id: r.id, record: withdrawn(r) })),
      result: {},
    }
  },
})

// 利用者の、OK のあとが閉じる以外のクローズリクエストへの OK: OK 済みにし、尋ねた AI に取り込むよう伝える（AI が居なければ伝えず、参加の文で伝える）
export const CLOSE_REQUEST_OK = kit.defineAction({
  id: "close-request-ok",
  aiDescription:
    "Done by the user's screen when the user presses OK on a close request (on.record) whose afterOk is ai-closes or ask-again (only the user): it becomes okayed, and the AI that asked is told to deliver the work.",
  title: "OK a close request",
  target: CLOSE_REQUEST.id,
  userOnly: true,
  reads: () => [{ subject: WORKROOM.id, where: [] }],
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the close request with on.record" }
    if (now.state !== "asking") return { declined: `the close request is already ${now.state}` }
    const afterOk = now.afterOk ?? "close"
    if (afterOk === "close") return { declined: "OK on this close request closes the work: do its close action" }
    const name = workroomNameIn(ctx, now.workroom)
    return {
      next: { ...now, state: "okayed" as const, okayedAt: ctx.now },
      result: {},
      ...(typeof name !== "string"
        ? {}
        : {
            payloads: [
              {
                to: { workroom: name },
                text: okayedText(now.id, afterOk, closeWorkActionOf(ctx.catalog, now.work)),
                noRecipient: "skip" as const,
              },
            ],
          }),
    }
  },
})

// 直しを頼む文の長さの上限
const REVISE_MAX = 1000

// 利用者の、尋ねているクローズリクエストへの直しを頼む文: 取り下げ、頼みの文を尋ねた AI に送る
export const CLOSE_REQUEST_REVISE = kit.defineAction({
  id: "close-request-revise",
  aiDescription: `Done by the user's screen when the user asks for changes on a close request (on.record) that is asking (only the user): text (up to ${REVISE_MAX} characters) goes to the AI that asked, and the close request is withdrawn.`,
  title: "Ask for changes on a close request",
  target: CLOSE_REQUEST.id,
  userOnly: true,
  reads: () => [{ subject: WORKROOM.id, where: [] }],
  args: z.strictObject({ text: z.string().trim().min(1).max(REVISE_MAX) }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the close request with on.record" }
    if (now.state !== "asking") return { declined: `the close request is already ${now.state}` }
    const name = workroomNameIn(ctx, now.workroom)
    if (typeof name !== "string") return { declined: "the workroom that asked is gone" }
    return {
      next: { ...now, state: "withdrawn" as const, settledAt: ctx.now, revise: args.text },
      result: {},
      payloads: [
        {
          to: { workroom: name },
          text: `The user asked for changes instead of OK on your close request ${idInText(now.id)} (it is withdrawn): ${args.text}`,
        },
      ],
    }
  },
})

// ワークルームの作業が替わったら、同じ書き込みで、そのワークルームの尋ねている・OK 済みのクローズリクエストのうち、今の作業でなくなった物を終える:
// 作業の種類が閉じたと答えれば閉じた、そうでなければ取り下げた
export const FOLLOW_CLOSE_REQUEST_SETTLED: FollowStepDef = {
  watches: { having: "workroomWork" },
  writes: [CLOSE_REQUEST.id],
  reads: (_change, catalog) =>
    [
      { subject: CLOSE_REQUEST.id, where: [{ key: "state", eq: "asking" }] },
      { subject: CLOSE_REQUEST.id, where: [{ key: "state", eq: "okayed" }] },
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
    const live = [
      ...read.find(CLOSE_REQUEST.id, [{ key: "state", eq: "asking" }]),
      ...read.find(CLOSE_REQUEST.id, [{ key: "state", eq: "okayed" }]),
    ]
    const records = live.flatMap(found => {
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
