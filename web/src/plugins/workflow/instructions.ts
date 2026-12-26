// 受領時の Git の選択と受け手のモデルから、通知に添える場面を選ぶ。長い参加通知からの読み直しでも同じ選択を使う。
import { z } from "zod"
import { NO_WORKROOM, type RecordReader, workroomOfActor } from "../../plugin-api"
import { aiProgramOf } from "../base"
import { ASSIGNMENT } from "./assignment"
import { kit } from "./kit"
import { delivery, promptText } from "./prompts"
import {
  applies,
  COMMON,
  empty,
  enabled,
  PROJECT_SCENES,
  type Scene,
  type Settings,
  type Target,
  TICKET,
  WORKFLOW,
} from "./settings"

const CURRENT = "@matomezu/taskboard:current-work"
const READS = [TICKET, CURRENT, ASSIGNMENT.id, WORKFLOW.id] as const
const EVENT = z.enum(["all", "work", "role", "note", "message", "stall"])
type Event = z.infer<typeof EVENT>
const labels: Record<Scene, string> = {
  receive: "On assignment",
  ask: "Asking the user",
  answer: "When answers arrive",
  branch: "Prepare branch",
  mergePR: "Check PR merge",
  complete: "Completion",
  build: "Implementation and testing",
  review: "Review",
  deliver: "Delivery",
  refresh: "Long conversations",
  stall: "When stalled",
  join: "On joining",
  admin: "As administrator",
  note: "On annotations",
  message: "On AI requests",
}
const current = z.object({ ticket: z.string() })
const ticket = z.object({ project: z.string() })
type Read = RecordReader["record"]
function settings(read: Read, id: string) {
  return WORKFLOW.record.safeParse(read(WORKFLOW.id, id)).data ?? empty(id)
}
function projectSettings(read: Read, room: string) {
  const id = current.safeParse(read(CURRENT, room)).data?.ticket
  if (!id || id === "none") return
  const project = ticket.safeParse(read(TICKET, id)).data?.project
  if (!project) return
  const assigned = ASSIGNMENT.record.safeParse(read(ASSIGNMENT.id, room)).data
  // 機能が入る前に受けたチケットでは、後から決めた Git の選択を使わない。
  return { ...settings(read, project), git: assigned?.ticket === id ? assigned.git : undefined }
}
function instructions(read: Read, room: string, event: Event, target: Target, admin: boolean) {
  const lines: string[] = []
  function add(s: Settings, scene: Scene) {
    if (!applies(s, scene) || !enabled(s, scene)) return
    const when =
      scene === "review" && s.git !== "none"
        ? ` (${s.review === "both" ? "before and after" : (s.review ?? "before")} delivery)`
        : ""
    lines.push(`${labels[scene] + when}: ${JSON.stringify(promptText(s, scene, target))}`)
  }
  if (event === "work" || event === "all" || event === "stall") {
    const s = projectSettings(read, room)
    if (s) {
      if (event === "stall") add(s, "stall")
      else {
        const policy =
          s.git === "none"
            ? enabled(s, "review")
              ? "Do not use Git. Report results in the close request only. The user's OK closes the ticket."
              : "Do not use Git. No review. Report results in ticket-complete's report field only."
            : `Git: ${s.git ?? "unset"}. Review: ${s.review ?? "before"}. Delivery: ${delivery(s)}.`
        lines.push(`Settings take precedence. If text conflicts, ask before acting. ${policy}`)
        if (s.git === "pr")
          lines.push(
            "Only merge when the user explicitly requests it for this PR. Approval to submit is not permission to merge.",
          )
        for (const scene of PROJECT_SCENES) if (scene !== "stall") add(s, scene)
      }
    }
  }
  if (event !== "work" && event !== "stall") {
    const shared = settings(read, COMMON)
    if (event === "all") add(shared, "join")
    if (event === "role" || admin) add(shared, "admin")
    if (event === "note" || event === "message") add(shared, event)
  }
  return lines.length ? `Workflow instructions (follow any instruction to wait). ${lines.join(" ")}` : ""
}
const args = z.strictObject({ event: EVENT, program: z.string(), model: z.string().optional(), admin: z.boolean() })
export const READ = kit.defineAction({
  id: "workflow-read",
  title: "Read the workflow",
  target: "library",
  history: false,
  permissionScope: "unknown",
  args,
  readsSubjects: () => READS,
  aiDescription: "Read your full workflow instructions. Use the arguments supplied in the notice.",
  run: (library, { event, admin, ...target }, ctx) => {
    const room = workroomOfActor(ctx.actor)
    if (room === NO_WORKROOM || !ctx.record) return { declined: "join a workroom first" }
    return { next: library, result: { instructions: instructions(ctx.record, room, event, target, admin) } }
  },
})
export const INSTRUCTIONS = {
  reads: READS,
  forNotice(
    n: { event: string; room: string; ai: string; model: string; admin: boolean },
    read: RecordReader,
  ): { text: string; short: string } | undefined {
    const event = EVENT.safeParse(n.event).data
    if (!event) return
    const target = { program: aiProgramOf(n.ai), model: n.model.trim() || undefined }
    const text = instructions(read.record, n.room, event, target, n.admin)
    if (!text) return
    const arg = { event, ...target, admin: n.admin }
    return { text, short: `Read the full workflow with perform ${JSON.stringify({ action: READ.id, args: arg })}` }
  },
}
