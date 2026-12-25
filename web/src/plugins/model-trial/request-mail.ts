// 試験の頼みの郵便（trial-request-mail）: 頼み 1 つごとに 1 通足す。変わらない所だけを写して持ち、成り行きは頼みのレコードから出す（TrialRequestMail.tsx）。
// 行き先は持たず、種類のボタンで始める・断る
import { z } from "zod"
import type { RecordReader } from "../../plugin-api"
import { kit } from "./kit"
import { isStartable, NAME, REQUEST, type TrialRequest } from "./request"

const INBOX_QUESTION = "@matomezu/base:inbox-question"

const PROPS = z.strictObject({
  request: z.string().min(1),
  kind: z.enum(["model", "workflow"]),
  target: NAME,
  host: NAME.optional(), // ペアリングしたホストの AI なら、そのホストエイリアス
})
export type TrialRequestMailProps = z.output<typeof PROPS>
export const trialRequestMailOf = (props: unknown): TrialRequestMailProps | undefined => PROPS.safeParse(props).data

export const REQUEST_MAIL = kit.defineMail({
  id: "trial-request-mail",
  title: "Trial request",
  aiDescription: `It comes to the user by itself each time ${kit.name("trial-request-ask")} asks for a trial. You do not send it.`,
  props: PROPS,
  inboxSection: INBOX_QUESTION,
  aiBrief: (p: TrialRequestMailProps) => `asks for a ${p.kind} trial of ${p.target}${p.host ? ` on ${p.host}` : ""}`,
  shown: {
    title: (p: TrialRequestMailProps, t) =>
      p.host
        ? t(
            kit.message(
              p.kind === "model" ? "Model trial of {name} on {host}" : "Workflow trial with {name} on {host}",
            ),
            {
              name: p.target,
              host: p.host,
            },
          )
        : t(kit.message(p.kind === "model" ? "Model trial of {name}" : "Workflow trial with {name}"), {
            name: p.target,
          }),
  },
  // 利用者がまだ決めていない間は、受信トレイで上に並べる。頼んだ AI は待たせない
  awaitsUserReads: [REQUEST.id],
  unansweredByUser: (mail, read: RecordReader) => {
    const p = trialRequestMailOf(mail.props)
    const request = p && REQUEST.record.safeParse(read.record(REQUEST.id, p.request)).data
    return request !== undefined && isStartable(request)
  },
})

export const mailPropsOf = (r: TrialRequest): TrialRequestMailProps => ({
  request: r.id,
  kind: r.project === undefined ? "model" : "workflow",
  target: r.target.name,
  ...("host" in r.target ? { host: r.target.host } : {}),
})
