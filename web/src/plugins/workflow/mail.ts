// 設定の郵便。送り手と送り先はホストが確かめた情報を使い、受信だけでは設定を変えない。
import { z } from "zod"
import { idRef, isPairedHost, NO_RECORD, UNDELIVERED_ARGS } from "../../plugin-api"
import { MAIL, mailAdded, readsMailSender } from "../base"
import { kit } from "./kit"
import { COMMON, empty, PROJECT, WORKFLOW } from "./settings"
import { ATTACHMENT, exported, inspect, snapshot } from "./transfer"

const props = z.strictObject({ common: z.boolean() })
export const WORKFLOW_MAIL = kit.defineMail({
  id: "workflow-mail",
  title: "Workflow mail",
  aiDescription: "A workflow sent by a paired user for comparison.",
  props,
  shown: { title: (p: z.infer<typeof props>, t) => t(kit.message(p.common ? "Common mail" : "Project mail")) },
})
const failure = z.strictObject({ hostId: z.string(), reason: z.string() })
export const FAILURE = kit.defineMail({
  id: "failure",
  title: "Delivery failed",
  aiDescription: "A workflow delivery problem.",
  props: failure,
  shown: {
    title: (p: z.infer<typeof failure>, t) =>
      t(kit.message(p.reason === "no-answer" ? "Unconfirmed" : "Delivery failed")),
    body: (p: z.infer<typeof failure>, t) =>
      t(
        kit.message(
          p.reason === "unreachable"
            ? "Unreachable"
            : p.reason === "refused" || p.reason === "not-accepted"
              ? "Refused"
              : "Retry",
        ),
      ),
  },
})
export const RECEIVE = kit.defineAction({
  id: "workflow-receive",
  title: "Workflow mail",
  aiDescription: "Receive settings from a paired user.",
  target: MAIL.id,
  receives: "messages",
  unattended: true,
  reads: (_, actor) => readsMailSender(actor),
  writes: [ATTACHMENT.id],
  args: z.strictObject({ file: ATTACHMENT.record.shape.file }),
  run: (now, { file }, ctx) => {
    if (now !== NO_RECORD || !isPairedHost(ctx.actor) || !inspect(file))
      return { declined: "expected a new workflow from a paired user" }
    const added = mailAdded(ctx, {
      mail: WORKFLOW_MAIL.id,
      from: "",
      sentAt: ctx.now,
      props: { common: file.scope === "common" },
    })
    if ("declined" in added) return added
    const id = added.next.id
    return { next: added.next, others: [{ subject: ATTACHMENT.id, id, record: { id, file } }], result: {} }
  },
})
export const UNDELIVERED = kit.defineAction({
  id: "workflow-undelivered",
  title: "Delivery failed",
  aiDescription: "Notify the sender of a delivery problem.",
  target: MAIL.id,
  receives: "undelivered",
  reads: (_, actor) => readsMailSender(actor),
  args: UNDELIVERED_ARGS,
  run: (now, { hostId, reason }, ctx) => {
    if (now !== NO_RECORD || !hostId) return { declined: "expected a failed host delivery" }
    const added = mailAdded(ctx, { mail: FAILURE.id, from: "", sentAt: ctx.now, props: { hostId, reason } })
    return "declined" in added ? added : { next: added.next, result: {} }
  },
})
export const SEND = kit.defineAction({
  id: "workflow-send",
  title: "Send",
  aiDescription: "Send the reviewed workflow to paired users.",
  target: "library",
  userOnly: true,
  history: false,
  permissionScope: "unknown",
  readsSubjects: () => [PROJECT, WORKFLOW.id],
  args: z.strictObject({
    id: idRef(z.string().min(1)),
    expected: z.string(),
    hosts: z.array(z.string().min(1)).min(1),
  }),
  run: (library, { id, expected, hosts }, ctx) => {
    if (id !== COMMON && ctx.record?.(PROJECT, id) === NO_RECORD) return { declined: "the project is gone" }
    const stored = ctx.record?.(WORKFLOW.id, id)
    const current = stored === NO_RECORD ? empty(id) : WORKFLOW.record.safeParse(stored).data
    if (!current || snapshot(current) !== expected) return { declined: "workflow changed" }
    const file = exported(current)
    return {
      next: library,
      result: {},
      payloads: [...new Set(hosts)].map(hostId => ({
        id: ctx.newId(),
        to: { hostId, receiver: RECEIVE.id },
        args: { file },
        undelivered: { receiver: UNDELIVERED.id },
      })),
    }
  },
})
