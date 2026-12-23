// 変更提案郵便: AI のアクションが編集ロックで断られたとき（being-edited）、AI がそのアクションを郵便に乗せて利用者に届け、利用者が押すと反映される郵便。
// 種類は proposal。送るのは proposal-send（AI も送れる）、反映するのは proposal-apply（ページだけを名指す提案なら proposal-apply-page）、反映した・失敗したを郵便に残すのは proposal-settle（どちらも利用者だけ）。
// 乗せられるのは 1 冊のブックか、ページ 1 枚の、既にある物を変える・消すアクションだけ（物を足すアクション・利用者だけのアクション・画面の履歴に入らないアクションは乗せられない）。
// 送るときに変更を試しに当て（ブックは変えない）、当たる物のその時の自分の値（own-values.ts の ownValuesOf）を、その物のある所（ページかブック）ごとに郵便にしまう。反映のときに今の値と比べ、
// 少しでも違う・無いなら失敗にする。反映は 1 つのアクションで、乗せた変更を順に行い、1 つでも断られたら全部取り消す。
// 送ると AI 編集チケットを作り、反映したら閉じ、失敗したら失敗にし、反映も失敗もしないまま郵便が消えたら消えたと記す（郵便箱の上限で消えたか、利用者が消したか。
// 失敗と消えたことは、次の利用者トリガートークのときに AI に渡る）
// 同じ種類の郵便に、もう 1 つの形がある: 利用者だけのアクションの許しを利用者に求める提案（ask.ts）

import { z } from "zod"
import { USER } from "../../../core/actor"
import { isBinderBackgroundIn } from "../../../core/binder-background"
import { findPage, NO_PAGE, pagesOf } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import {
  type ActionContext,
  type ActionDef,
  actionIdShape,
  type DelegatedSubject,
  type RunContext,
} from "../../../core/def/action"
import { bookOf } from "../../../core/folders-books"
import { bookIdOf } from "../../../core/folders-tree"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import { versionsUsed } from "../../../core/page-versions"
import { type PageAt, performById } from "../../../core/perform"
import { NOT_IN_BOOK } from "../../../core/perform-permit"
import { targetPageIn } from "../../../core/perform-world"
import type { ItemPage } from "../../../core/placed"
import { NO_RECORD, REMOVED } from "../../../core/records"
import { sameData } from "../../../core/same"
import type { Book } from "../../../core/schema/book"
import { kit } from "../kit"
import { SENT_BODY_MAX, type StagePlace } from "./mail"
import { type Compared, ownChangedIn, ownValuesOf } from "./own-values"
import {
  type AnyProposal,
  AnyProposalSchema,
  type AskProps,
  AskSchema,
  type Change,
  ChangesSchema,
  DECLINE_REASON_MAX,
  isAsk,
  outdated,
  PROPOSAL_KIND,
  type ProposalProps,
  ProposalSchema,
  proposalOf,
  proposedEntry,
  type Snapshot,
  SnapshotSchema,
  unsettled,
} from "./proposal-props"
import { MAIL, mailAdded, readsMailSender } from "./subject"

export const MAIL_PROPOSAL = kit.defineMail({
  id: PROPOSAL_KIND,
  title: "Mail proposal",
  aiDescription:
    "Changes sent for the user to apply with one press. Either actions you could not do because the user was editing what they change (being-edited; send it with proposal-send), or one change only the user can make, which you ask the user to allow once (asked is the action, proposed what it changes; send it with proposal-ask).",
  props: AnyProposalSchema,
  aiBrief: (p: AnyProposal) => p.title,
  shown: {
    title: (p: AnyProposal) => p.title,
    // 許しを求める提案の理由は、変わる所と一緒に下の行が描く
    body: (p: AnyProposal) => (isAsk(p) ? "" : p.body),
  },
  // 反映も失敗もしていない提案が消えたら、AI 編集チケットを消えたと記す（形の合わない郵便は直せないので、何もしない）
  ticketOnRemoved: (mail, cause) => {
    const p = proposalOf(mail)
    return p && !isAsk(p) && unsettled(p)
      ? { book: proposedEntry(p), key: mail.id, outcome: REMOVED, cause }
      : undefined
  },
  // 反映も失敗もしていない間は、利用者の答え（反映）を待つ
  awaitsUser: mail => {
    const p = proposalOf(mail)
    return p !== undefined && unsettled(p)
  },
})

// 変更を乗せる先: ブックか、ページ 1 枚（ブックの中でも外でもよい。行う側に渡す対象の形 PageAt のまま）
type CarryOn = Book | PageAt
const isPageAt = (on: CarryOn): on is PageAt => "page" in on

// 乗せる先 on の、自分の値を比べる値（ブックか、そのページ）
function comparedOf(on: CarryOn): Compared {
  if (!isPageAt(on)) return on
  if (on.book === NOT_IN_BOOK) return on.held
  const found = findPage(on.book, on.page)
  return found === NO_PAGE ? NO_PAGE : found.page
}

// 変更 c（アクションの定義 def）を、乗せる先 on に行うときに渡す対象（乗せられないなら、断りの英語の文）
function carriedTo(
  on: CarryOn,
  c: Change,
  def: ActionDef,
): CarryOn | { page: string; book: Book } | { declined: string } {
  if (isPageAt(on)) {
    if (def.target !== "page")
      return { declined: "this proposal names only a page, so only actions whose target is page can be carried" }
    return c.on?.page === on.page ? on : { declined: "give on.page: the page of this proposal" }
  }
  if (def.target === "page" && c.on === undefined)
    return { declined: "its target is page; give on.page, as for perform" }
  if (def.target === "book" && c.on !== undefined)
    return { declined: "its target is book; leave on out (it is done on the book of the mail)" }
  // ブックに無いページなら、行う側が断る
  return c.on === undefined ? on : { book: on, page: c.on.page }
}

// 乗せる先 on で、変更を行った後の値 next（ブックか、ブックの外のページ）を、次の変更を乗せる先にする
function carriedOn(on: CarryOn, next: Book | ItemPage): CarryOn {
  if (!isPageAt(on)) return next as Book
  return on.book === NOT_IN_BOOK ? { ...on, held: next as ItemPage } : { ...on, book: next as Book }
}

// 乗せた変更 changes を、on に順に行った結果（利用者のアクションとして。どれかが乗せられない・断られたら、その理由の英語の文）。
// tried なら、1 つずつ perform で試す（送るとき。読むだけの物に、ノーマライズと認可ステップもかける）。そうでなければ、アクションデリゲートで 1 つずつ行い
// （送ってから反映するまでにプラグインが変わっていても、所のタイプで使えないアクションは行わない）、ノーマライズと認可ステップは、反映のアクションを行う perform に 1 回だけ任せる
// （中で整えると、整えた所を run が書いたことになって断られるため）。変更提案郵便は履歴に入らない・編集ロックを扱うアクションを乗せない（郵便の方針）
function carry(
  on: CarryOn,
  changes: readonly Change[],
  ctx: RunContext,
  tried: boolean,
): { after: Compared } | { declined: string } {
  const { actor: _, library: __, records: ___, number: ____, ...rest } = ctx
  const user: ActionContext = { ...rest, actor: USER }
  let after = on
  for (const [i, c] of changes.entries()) {
    const def = ctx.catalog.actions.get(c.action)
    const what = `change ${i + 1} (${c.action})`
    if (!def) return { declined: `${what}: there is no action with that id` }
    if ((def.target !== "book" && def.target !== "page") || def.userOnly || def.history === false || def.lockedForUser)
      return { declined: `${what}: only actions that change a book or a page can be carried` }
    const subject = carriedTo(after, c, def)
    if ("declined" in subject) return { declined: `${what}: ${subject.declined}` }
    const adds = `${what}: it adds things; only changes to things there now can be carried`
    if (tried) {
      let added = false
      const counted = {
        ...user,
        newId: () => {
          added = true
          return user.newId()
        },
      }
      const done = performById(subject, c.action, c.args, counted)
      if (added) return { declined: adds }
      if (!done.ok)
        return {
          declined: `${what} is refused (${done.reason}${"detail" in done && done.detail ? `: ${done.detail}` : ""})`,
        }
      after = carriedOn(after, done.next as Book | ItemPage)
      continue
    }
    // ブックの外のページ（反映の run が受けたページそのもの）は、値のまま渡す
    const done = ctx.delegate.perform(
      ("held" in subject ? { held: subject.held } : subject) as DelegatedSubject,
      c.action,
      c.args,
    )
    if (done.ok && done.newIds > 0) return { declined: adds }
    if (!done.ok)
      return {
        declined: done.reason === "refused" ? `${what} is refused` : `${what}: it cannot be done on this book or page`,
      }
    after = carriedOn(after, done.next as Book | ItemPage)
  }
  return { after: comparedOf(after) }
}

// ブックかページ at の今の値が、送った時の値 snapshot から変わった・無くなった物の id
export function proposalChanged(at: Compared, snapshot: Snapshot): string[] {
  const now = ownValuesOf(at)
  return Object.entries(snapshot).flatMap(([within, values]) =>
    Object.entries(values)
      .filter(([id, v]) => !now.get(within)?.has(id) || !sameData(now.get(within)?.get(id), v))
      .map(([id]) => id),
  )
}

// 送った時の値 snapshot が持つ、物の id の全部
export const snapshotIds = (snapshot: Snapshot): string[] => Object.values(snapshot).flatMap(v => Object.keys(v))

// 引数の値 args の、乗せた変更の並び changes を辿る形: 変更ごとに、その args を、乗せたアクションの引数の id の入る所で辿る（無いアクションなら辿らない）
function changesIdShape(args: unknown, catalog: CoreCatalog): z.ZodType {
  const changes = typeof args === "object" && args !== null ? (args as { changes?: unknown }).changes : undefined
  if (!Array.isArray(changes)) return z.unknown()
  const one = (c: unknown): z.ZodType => {
    const action = typeof c === "object" && c !== null ? (c as { action?: unknown }).action : undefined
    const def = typeof action === "string" ? catalog.actions.get(action) : undefined
    return z.looseObject({ args: def ? actionIdShape(def, (c as { args?: unknown }).args, catalog) : z.unknown() })
  }
  const [first, ...rest] = changes.map(one)
  return first ? z.tuple([first, ...rest]) : z.unknown()
}

// 送る引数が言う、変更を乗せる先（読むだけの書庫 ctx.library から。無ければ断る）
function carryOnOf(ctx: ActionContext, args: { book?: string; page?: string }): CarryOn | { declined: string } {
  const { library } = ctx
  if (args.book !== undefined)
    return (
      (library && bookOf(library, args.book)) ?? {
        declined: "there is no book with that id (see list_books; for a page that is not in a book, give page alone)",
      }
    )
  if (args.page === undefined) return { declined: "give book, or page alone" }
  // ページだけの反映は、そのページ単独で行う（ブックを見て決まる変更は、送るときと答えが変わりうる）ので、ブックの外のページだけ
  const inBook = library && bookIdOf(library.folders, args.page)
  if (inBook) return { declined: `that page is in a book: give book (${idInText(inBook)}) too` }
  const at = library && targetPageIn(library, { page: args.page })
  if (!library || !at || "ok" in at) return { declined: "there is no page with that id" }
  // バインダ背景のページは、ブックへの提案でも乗せない（並びのページだけを比べる）
  if (isBinderBackgroundIn(library, args.page))
    return { declined: "the background of a binder cannot be changed by a proposal" }
  return at
}

export const PROPOSAL_SEND = kit.defineAction({
  id: "proposal-send",
  aiDescription:
    "Send a change proposal mail: when an action of yours on a book or a page was refused with being-edited (the user is editing what it changes), put the actions here and the user applies them with one press when done. from your short name (as in mail-send), title (80 characters at most) tells the user what it changes, and body (optional, 300 characters at most, Markdown) tells briefly what it changes and why. book is the book, page the page they change (leave it out if they change several pages); or, for a page that is not in a book, give page alone, without book (every action then has target page and that page in on). changes are the actions in order, each {action, args, on} as you would perform it: for an action whose target is page, on is {page} (for a mail that names a book, a page of that book); for an action whose target is book, leave on out (it is done on that book). Only actions that change things there now can be carried: no actions that add things, and only one book or page per mail. They are tried now without changing anything: if one cannot be done, nothing is sent and why is returned. When the user applies it, it fails if what it changes was changed or removed after you sent it; then nothing is changed and you are told the next time the user talks to you (think again from what is there then). If the mail is removed before it is applied (the mailbox keeps the newest 200 mails, or the user removes it), you are told that too, the next time the user talks to you. Returns the mail's id.",
  title: "Send a change proposal",
  target: MAIL.id,
  reads: (_, actor) => readsMailSender(actor),
  // 読むのは、変えるブック 1 冊か、変えるページの在る所だけ
  readsLibrary: args => [proposedEntry(args)],
  args: z.strictObject({
    from: z.string().trim().min(1).max(40),
    title: ProposalSchema.shape.title,
    body: z.string().max(SENT_BODY_MAX).optional(),
    book: idRef(z.string().min(1)).optional(),
    page: idRef(z.string().min(1)).optional(),
    changes: ChangesSchema,
  }),
  argsShapeFor: (args, catalog) => z.looseObject({ changes: changesIdShape(args, catalog) }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this sends a new mail: leave on out" }
    const on = carryOnOf(ctx, args)
    if ("declined" in on) return on
    const was = comparedOf(on)
    const carried = carry(on, args.changes, ctx, true)
    if ("declined" in carried) return carried
    const touched = ownChangedIn(was, carried.after).filter(t => t.id !== args.book)
    if (touched.length === 0) return { declined: "the changes change nothing" }
    const before = ownValuesOf(was)
    const snapshot: Record<string, Record<string, unknown>> = {}
    for (const t of touched) snapshot[t.within] = { ...snapshot[t.within], [t.id]: before.get(t.within)?.get(t.id) }
    // 変えるページ（変える前と後）の物の定義の、今の版
    const within = new Set(touched.map(t => t.within))
    const defVersions = versionsUsed(
      ctx.catalog,
      [was, carried.after]
        .flatMap(v => (v === NO_PAGE ? [] : "lineup" in v ? pagesOf(v) : [v]))
        .filter(p => within.has(p.id)),
    )
    // 郵便の行き先に添える物: 変えるページの中の、当たる物（ページそのものは除く）
    const things = touched.filter(t => t.within === args.page && t.id !== args.page).map(t => t.id)
    const at = { ...(args.book ? { book: args.book } : {}), ...(args.page ? { page: args.page } : {}) }
    const added = mailAdded(ctx, {
      mail: MAIL_PROPOSAL.id,
      from: args.from,
      sentAt: ctx.now,
      to: { ...at, ...(args.page && things.length > 0 ? { ids: things } : {}) } as StagePlace,
      props: {
        title: args.title,
        body: args.body ?? "",
        ...at,
        changes: args.changes,
        snapshot,
        ...(Object.keys(defVersions).length > 0 ? { defVersions } : {}),
      } satisfies ProposalProps,
    })
    if ("declined" in added) return added
    return {
      next: added.next,
      result: { mail: added.next.id },
      aiEditTickets: [{ book: proposedEntry(args), key: added.next.id, outcome: "open" as const }],
    }
  },
})

// 反映の断りの種類: 送ったあとに当たる物が変わった・無くなった（changed）、乗せた変更が断られた（refused）
export const PROPOSAL_CHANGED = kit.name("proposal-changed")
export const PROPOSAL_OUTDATED = kit.name("proposal-outdated")
const PROPOSAL_REFUSED = kit.name("proposal-refused")

const ApplyArgs = z.strictObject({
  page: idRef(z.string().min(1)).optional(),
  changes: ChangesSchema,
  snapshot: SnapshotSchema,
  defVersions: ProposalSchema.shape.defVersions,
})

const ApplyPageArgs = ApplyArgs.omit({ page: true })

// 反映: 送った時から変わっていなければ、乗せた変更を on に順に行う
function applied(
  on: CarryOn,
  args: z.output<typeof ApplyPageArgs>,
  ctx: RunContext,
): { next: Compared; result: object } | { declined: string; kind: string } {
  if (outdated(ctx.catalog, args.defVersions))
    return {
      declined: "the plugins were updated after it was sent, so this proposal cannot be used",
      kind: PROPOSAL_OUTDATED,
    }
  const changed = proposalChanged(comparedOf(on), args.snapshot)
  if (changed.length > 0)
    return { declined: `changed after it was sent: ${changed.join(", ")}`, kind: PROPOSAL_CHANGED }
  const carried = carry(on, args.changes, ctx, false)
  return "declined" in carried ? { ...carried, kind: PROPOSAL_REFUSED } : { next: carried.after, result: {} }
}

export const PROPOSAL_APPLY = kit.defineAction({
  id: "proposal-apply",
  attach: { books: true },
  userOnly: true,
  lockedForUser: true,
  aiDescription:
    "Done by the user's screen when the user applies a change proposal mail (only the user): the carried changes, in order, all or none.",
  title: "Apply a change proposal",
  target: "book",
  takesBook: true, // 運んだ変更には、ブックの名前や設定を変える物もある
  // 変えるページが分かればそのページと当たる物。分からなければ所は言えず、ページのロックは行った後の keeps が止める
  permissionScope: (args: z.output<typeof ApplyArgs>) =>
    args.page ? { page: args.page, ids: Object.keys(args.snapshot[args.page] ?? {}) } : {},
  args: ApplyArgs,
  run: (book, args, ctx) =>
    applied(book, args, ctx) as { next: Book; result: object } | { declined: string; kind: string },
})

export const PROPOSAL_APPLY_PAGE = kit.defineAction({
  id: "proposal-apply-page",
  attach: { pages: true },
  userOnly: true,
  lockedForUser: true,
  aiDescription:
    "Done by the user's screen when the user applies a change proposal mail that names only a page (only the user): the carried changes, in order, all or none.",
  title: "Apply a change proposal",
  target: "page",
  permissionScope: (args: z.output<typeof ApplyPageArgs>) => snapshotIds(args.snapshot),
  args: ApplyPageArgs,
  run: (page, args, ctx) =>
    applied({ book: NOT_IN_BOOK, page: page.id, held: page, folders: [] }, args, ctx) as
      | { next: ItemPage; result: object }
      | { declined: string; kind: string },
})

// 結果ごとの引数: 失敗は、乗せた変更なら変わった物の changed、許しを求める提案なら行えなかったわけ failedBecause。断るのは、許しを求める提案だけ
const SettleArgs = z.discriminatedUnion("outcome", [
  z.strictObject({ outcome: z.literal("applied") }),
  z.strictObject({
    outcome: z.literal("failed"),
    changed: z.array(z.string().min(1)).optional(),
    failedBecause: AskSchema.shape.failedBecause,
  }),
  z.strictObject({ outcome: z.literal("declined"), reason: z.string().trim().max(DECLINE_REASON_MAX).optional() }),
])

// 許しを求める提案 p に、結果 args を時点 at で残した中身（AI に知らせるのは、郵便の変わりに応じるフォローステップ。ask.ts）
function settledAsk(p: AskProps, args: z.output<typeof SettleArgs>, at: string): AskProps {
  if (args.outcome === "applied") return { ...p, appliedAt: at }
  if (args.outcome === "failed") return { ...p, failedAt: at, failedBecause: args.failedBecause ?? "refused" }
  return { ...p, declinedAt: at, ...(args.reason ? { reason: args.reason } : {}) }
}

export const PROPOSAL_SETTLE = kit.defineAction({
  id: "proposal-settle",
  aiDescription:
    "Done by the user's screen when the user settles the change proposal mail named by on.record (only the user): it was applied (or allowed), it failed (changed is what was changed or removed; for a mail that asks to allow a change, failedBecause tells whether the change had changed or was refused), or, only for a mail that asks to allow a change, it was declined (reason is what the user wrote). Refused if it was settled.",
  title: "Settle a change proposal",
  target: MAIL.id,
  userOnly: true,
  args: SettleArgs,
  run: (now, args, ctx) => {
    const found = now === NO_RECORD ? undefined : now
    const props = proposalOf(found)
    if (!found) return { declined: "name the change proposal mail with on.record" }
    if (!props) return { declined: `the mail ${idInText(found.id)} is not a change proposal` }
    if (!unsettled(props))
      return {
        declined: `the change proposal ${idInText(found.id)} was settled already (${props.appliedAt ? "applied" : props.failedAt ? "failed" : "declined"})`,
      }
    if (isAsk(props)) return { next: { ...found, props: settledAsk(props, args, ctx.now) }, result: {} }
    if (args.outcome === "declined")
      return { declined: "only a proposal that asks the user to allow a change can be declined" }
    const next: ProposalProps =
      args.outcome === "applied"
        ? { ...props, appliedAt: ctx.now }
        : { ...props, failedAt: ctx.now, changed: [...(args.changed ?? [])] }
    return {
      next: { ...found, props: next },
      result: {},
      aiEditTickets: [
        args.outcome === "applied"
          ? { book: proposedEntry(props), key: found.id, outcome: "closed" as const }
          : {
              book: proposedEntry(props),
              key: found.id,
              outcome: "failed" as const,
              changed: [...(args.changed ?? [])],
            },
      ],
    }
  },
})
