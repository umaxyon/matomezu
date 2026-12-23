// 利用者に許しを求める提案（変更提案郵便のもう 1 つの形）: 利用者だけのアクションか設定の項目のうち、利用者限定の提案対象（proposable.ts）を 1 つだけ郵便に乗せ、
// 利用者が郵便の中で変わる所を見て、その 1 回だけ許すか断る。許しを残さないので、もう 1 度変えるにはもう 1 度頼む。
// 送るのは proposal-ask（ワークルームの AI だけ）。許すと、窓が 1 つのアクションバルクに proposal-check（変わる所が送った時と同じかを確かめる）と、
// 乗せたアクション（利用者として行う）と、proposal-settle（結果を残す）を並べる。どれかが断られれば全部行わない。
// 許した・断った・行えなかった・決まる前に郵便が消えたことは、郵便の変わりに応じるフォローステップが、送ったワークルームの AI に知らせる
import { z } from "zod"
import type { Actor } from "../../../core/actor"
import { NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import type { CoreCatalog } from "../../../core/core-catalog"
import {
  type ActionContext,
  actionIdShape,
  type Declined,
  type LibraryRead,
  type RecordRead,
} from "../../../core/def/action"
import type { FollowStepDef } from "../../../core/def/follow-step"
import { idInText } from "../../../core/id-in-text"
import { NO_RECORD, REMOVED } from "../../../core/records"
import { sameData } from "../../../core/same"
import { kit } from "../kit"
import { SETTINGS_SET } from "../settings/actions"
import { SENT_BODY_MAX } from "./mail"
import { type ProposedChange, type ProposedFollow, proposableSettings, readerOf, settingChanges } from "./proposable"
import { MAIL_PROPOSAL, PROPOSAL_CHANGED, PROPOSAL_OUTDATED } from "./proposal"
import {
  type Asked,
  AskedSchema,
  type AskProps,
  AskSchema,
  askOutdated,
  isAsk,
  proposalOf,
  unsettled,
} from "./proposal-props"
import { MAIL, mailAdded, readsMailSender } from "./subject"

// 乗せる change の変わる所を作るのに読むレコード（設定・頼めないアクションなら無い）
function readsAsked(change: Asked, catalog: CoreCatalog): readonly RecordRead[] {
  return (
    catalog.actions.get(change.action)?.proposable?.reads(change.args, change.on?.record ?? NO_RECORD, catalog) ?? []
  )
}

// 変わる所を作るのに書庫を読むと名乗ったアクションを乗せたときだけ、ページメタと並びを読む
function readsLibraryAsked(change: Asked, catalog: CoreCatalog): LibraryRead {
  const asked = catalog.actions.get(change.action)?.proposable
  return asked && "readsLibrary" in asked ? "meta" : []
}

const SettingArgs = z.strictObject({ values: z.record(z.string(), z.unknown()) })

// 乗せる change を行うと変わる所と、一緒に起きる事の全部。頼めない・何も変わらないなら断る
function proposedOf(change: Asked, ctx: ActionContext): readonly (ProposedChange | ProposedFollow)[] | Declined {
  const def = ctx.catalog.actions.get(change.action)
  if (!def) return { declined: `there is no action ${change.action} (see actions)` }
  if (def.target === "library" || def.target === "settings") {
    if (change.on) return { declined: `leave change.on out: ${change.action} takes no on` }
  }
  let proposed: readonly (ProposedChange | ProposedFollow)[] | Declined
  if (def.id === SETTINGS_SET.id) {
    const values = Object.entries(SettingArgs.safeParse(change.args).data?.values ?? {})
    const [only] = values
    if (!only || values.length !== 1)
      return { declined: 'to ask for a setting, give args {"values": {"<setting id>": <value>}} with one setting' }
    proposed = settingChanges(ctx.catalog, only[0], only[1], id => ctx.setting?.(id))
  } else if (def.proposable)
    proposed = def.proposable.changes(change.args, change.on?.record ?? NO_RECORD, readerOf(ctx))
  else
    return {
      declined: def.userOnly
        ? `${change.action} is only for the user, and you cannot ask for it (actions lists what you can ask for as proposable)`
        : `${change.action} is not only for the user: do it with perform`,
    }
  if ("declined" in proposed) return proposed
  return proposed.length > 0 ? proposed : { declined: "the change changes nothing" }
}

// 引数の値 args の、乗せたアクションの引数を辿る形（無いアクションなら辿らない）
function changeIdShape(args: unknown, catalog: CoreCatalog): z.ZodType {
  const change = z.looseObject({ change: z.looseObject({ action: z.string(), args: z.unknown() }) }).safeParse(args)
    .data?.change
  const def = change && catalog.actions.get(change.action)
  return def
    ? z.looseObject({ change: z.looseObject({ args: actionIdShape(def, change.args, catalog) }) })
    : z.unknown()
}

const readsSettings = (catalog: CoreCatalog) => proposableSettings(catalog).map(d => d.id)

export const PROPOSAL_ASK = kit.defineAction({
  id: "proposal-ask",
  title: "Ask to allow a change",
  aiDescription: `Ask the user to allow one change that only the user can make (the actions and settings that actions lists as proposable). It sends a change proposal mail that shows the user your reason (body) and what changes, worked out by matomezu from what is there now; the user allows it once, or declines it. change is {action, args, on} as for perform (on only for an action whose target is a record); for a setting, action is ${SETTINGS_SET.id} with args {"values": {"<setting id>": <value>}}, one setting in one mail. Nothing changes until the user allows it, and you are told what the user decided. from is a short name that tells you from other AIs, title is one line, body is up to ${SENT_BODY_MAX} characters. Refused when the change changes nothing or is not one you can ask for. Returns {mail}.`,
  target: MAIL.id,
  reads: (args, actor: Actor, _on, catalog) => [...readsMailSender(actor), ...readsAsked(args.change, catalog)],
  readsSettings,
  readsLibrary: (args, catalog) => readsLibraryAsked(args.change, catalog),
  args: z.strictObject({
    from: z.string().trim().min(1).max(40),
    title: AskSchema.shape.title,
    body: z.string().trim().min(1).max(SENT_BODY_MAX),
    change: AskedSchema,
  }),
  argsShapeFor: changeIdShape,
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this sends a new mail: leave on out" }
    // 結果を知らせる先が要るので、ワークルームの AI だけが頼める
    if (workroomOfActor(ctx.actor) === NO_WORKROOM) return { declined: "only an AI in a workroom asks the user" }
    const proposed = proposedOf(args.change, ctx)
    if ("declined" in proposed) return proposed
    const defVersions = Object.fromEntries(
      readsAsked(args.change, ctx.catalog).map(r => [r.subject, ctx.catalog.subjects.get(r.subject)?.version ?? 1]),
    )
    const added = mailAdded(ctx, {
      mail: MAIL_PROPOSAL.id,
      from: args.from,
      sentAt: ctx.now,
      props: {
        title: args.title,
        body: args.body,
        asked: args.change,
        proposed: proposed.map(p => ("follows" in p ? p : { ...p, where: [...p.where] })),
        ...(Object.keys(defVersions).length > 0 ? { defVersions } : {}),
      } satisfies AskProps,
    })
    if ("declined" in added) return added
    if (!added.next.sender)
      return { declined: "no participant is joined in your workroom, so the answer could not reach you" }
    return { next: added.next, result: { mail: added.next.id } }
  },
})

export const PROPOSAL_CHECK = kit.defineAction({
  id: "proposal-check",
  title: "Check a change to allow",
  aiDescription:
    "Done by the user's screen just before the change the user allowed in the change proposal mail named by on.record, in the same write (only the user): refused if the mail was settled, carries another change, or what the change changes is not what the mail shows. Changes nothing.",
  target: MAIL.id,
  userOnly: true,
  reads: (args, _actor, _on, catalog) => readsAsked(args.change, catalog),
  readsSettings,
  readsLibrary: (args, catalog) => readsLibraryAsked(args.change, catalog),
  args: z.strictObject({ change: AskedSchema }),
  argsShapeFor: changeIdShape,
  run: (now, args, ctx) => {
    const props = now === NO_RECORD ? undefined : proposalOf(now)
    if (now === NO_RECORD || !props || !isAsk(props))
      return { declined: "name a change proposal mail that asks to allow a change with on.record" }
    if (!unsettled(props)) return { declined: `the change proposal ${idInText(now.id)} was settled already` }
    if (!sameData(args.change, props.asked)) return { declined: "the mail carries another change" }
    if (askOutdated(ctx.catalog, props.defVersions))
      return { declined: "matomezu or a plugin was updated after it was sent", kind: PROPOSAL_OUTDATED }
    const proposed = proposedOf(args.change, ctx)
    if ("declined" in proposed) return { ...proposed, kind: PROPOSAL_CHANGED }
    if (!sameData(proposed, props.proposed))
      return { declined: "what it changes was changed after it was sent", kind: PROPOSAL_CHANGED }
    return { next: now, result: {} }
  },
})

// 許しを求める提案 p（郵便 id）の結果を、送った AI に知らせる文（決まっていなければ undefined）。利用者の書いた理由は、AI の文と混ざらないように引用にする
function toldOf(id: string, p: AskProps, gone: boolean): string | undefined {
  const what = `your change proposal ${JSON.stringify(p.title)} (mail ${idInText(id)}, ${p.asked.action})`
  if (p.appliedAt) return `The user allowed ${what}, and it was done. It was allowed this once only.`
  if (p.declinedAt)
    return `The user declined ${what}: nothing was changed.${p.reason ? ` The reason the user wrote: ${JSON.stringify(p.reason)}` : ""}`
  if (p.failedAt)
    return p.failedBecause === "changed"
      ? `The user allowed ${what}, but it was not done: what it changes was changed after you sent it. Nothing was changed by it. Read it again before you ask again.`
      : `The user allowed ${what}, but it was not done: the change was refused. Nothing was changed by it.`
  return gone
    ? `The mail of ${what} was removed from the mailbox before the user decided (the user removed it, or the mailbox was full): nothing was changed.`
    : undefined
}

export const FOLLOW_ASK_TOLD: FollowStepDef<typeof MAIL.id> = {
  watches: MAIL.id,
  writes: [],
  follow: c => {
    if (c.before === NO_RECORD) return {}
    const before = proposalOf(c.before)
    const workroom = c.before.sender?.workroom
    if (!before || !isAsk(before) || !unsettled(before) || !workroom) return {}
    const after = c.after === REMOVED ? before : proposalOf(c.after)
    const text = after && isAsk(after) ? toldOf(c.id, after, c.after === REMOVED) : undefined
    return text ? { hostMessages: [{ workroom, text }] } : {}
  },
}
