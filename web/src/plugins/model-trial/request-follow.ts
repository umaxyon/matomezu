// 試験の頼みのフォローステップ: 成り行きを頼んだ AI に知らせる・決まる前に郵便が消えた頼みを閉じる・プラグインメッセージを許可しなくなったホストの試験の許しを消す
import { type FollowStepDef, idInText, NO_RECORD, REMOVED } from "../../plugin-api"
import { MAIL } from "../base"
import {
  ALLOW,
  isStartable,
  outcomeShown,
  PAIRED_HOST,
  REQUEST,
  type TrialRequest,
  targetNameOf,
  trialNameOf,
} from "./request"
import { REQUEST_MAIL, trialRequestMailOf } from "./request-mail"

// 頼み r の成り行きを知らせる文（知らせる事が無ければ undefined）。利用者の書いた理由は、matomezu の文と混ざらないように引用にする
function toldOf(r: TrialRequest): string | undefined {
  const what = `the ${trialNameOf(r)} of ${JSON.stringify(targetNameOf(r))} you asked for (${idInText(r.id)})`
  const { state } = r
  switch (state.kind) {
    case "asked":
    case "started":
      return undefined
    case "not-started":
      return `The user started ${what}, but it could not start: ${state.why}. The user can start it again from the mail.`
    case "closed":
      if (state.how === "declined")
        return `The user declined ${what}.${state.reason ? ` The reason the user wrote: ${JSON.stringify(state.reason)}` : ""}`
      return state.how === "given-up"
        ? `The user stopped waiting for the result of ${what}: the other host did not return it.`
        : `The mail of ${what} was removed before the user decided: it was not started.`
    case "ended": {
      const o = outcomeShown(state.outcome)
      if (o.kind === "interrupted") return `Ended without a score: ${what}. Why: ${o.why}.`
      const who = [o.program, o.model, ...(o.effort ? [o.effort] : [])].map(x => JSON.stringify(x)).join(", ")
      const { startedAt: _, endedAt: __, ...run } = o.run
      const marks =
        "items" in run ? { verdict: run.verdict, items: run.items } : { scenes: run.scenes, conditions: run.conditions }
      return `Done: ${what}, with ${who}. Score ${run.score} of 100. ${JSON.stringify(marks)} Read the rest with read_records, kind ${REQUEST.id}, id ${idInText(r.id)}.`
    }
  }
}

export const FOLLOW_REQUEST_TOLD: FollowStepDef<typeof REQUEST.id> = {
  watches: REQUEST.id,
  writes: [],
  // 新しい頼みと、数の上限で消えた頼みは知らせない
  follow: ({ before, after }) => {
    if (before === NO_RECORD || after === REMOVED || before.state.kind === after.state.kind) return {}
    const text = toldOf(after)
    return text === undefined ? {} : { hostMessages: [{ workroom: after.workroom, text }] }
  },
}

export const FOLLOW_MAIL_GONE: FollowStepDef<typeof MAIL.id> = {
  watches: MAIL.id,
  writes: [REQUEST.id],
  reads: ({ before }) => {
    const p = before === NO_RECORD || before.mail !== REQUEST_MAIL.id ? undefined : trialRequestMailOf(before.props)
    return p ? [{ subject: REQUEST.id, id: p.request }] : []
  },
  follow: ({ before, after }, ctx) => {
    if (before === NO_RECORD || after !== REMOVED || before.mail !== REQUEST_MAIL.id) return {}
    const id = trialRequestMailOf(before.props)?.request
    const request = id === undefined ? undefined : REQUEST.record.safeParse(ctx.record(REQUEST.id, id)).data
    if (!request || !isStartable(request)) return {}
    const record: TrialRequest = { ...request, state: { kind: "closed", at: ctx.now, how: "dropped" } }
    return { records: [{ subject: REQUEST.id, id: request.id, record }] }
  },
}

export const FOLLOW_HOST_REFUSED: FollowStepDef<typeof PAIRED_HOST> = {
  watches: PAIRED_HOST,
  writes: [ALLOW.id],
  reads: ({ id }) => [{ subject: ALLOW.id, id }],
  follow: ({ id, after }, ctx) =>
    after === REMOVED || after.receiverPayloads === "accepted" || ctx.record(ALLOW.id, id) === NO_RECORD
      ? {}
      : { records: [{ subject: ALLOW.id, id, record: REMOVED }] },
}
