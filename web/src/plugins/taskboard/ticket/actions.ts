// チケットのアクション。チケットを足す・直すは AI も行え、チケットを消す・ロックを外すは利用者だけ
import { z as zod } from "zod"
import { type ActionContext, type Actor, isUser, NO_WORKROOM, type Payload, workroomOfActor } from "../../../plugin-api"
import { AFTER_SWITCH, type AfterSwitch, isAdminActor, READS_ADMIN, READS_WORKROOM_KEYS } from "../../base"
import { byOf, type Records, readsBy, recordIn, workroomsOf } from "../by"
import { CURRENT_WORK, currentWorkSet } from "../current-work/work"
import { kit } from "../kit"
import { firstWorkingLane, inDoneLane, inWorkingLane, laneToWorkOn, PROJECT, type Project, UNSORTED } from "../project"
import { projectOf } from "../project/actions"
import { ticketLabel } from "./label"
import { type Candidate, type Resolved, resolve } from "./resolve"
import { PRIORITIES, PRIORITY_DEFAULT, TICKET, TICKET_NAME_MAX, type Ticket, VOLUME_DEFAULT, VOLUMES } from "./ticket"

// アクションが読んだチケット（reads が id で答えた物）
export const ticketOf = (ctx: Records, id: string): Ticket | undefined =>
  recordIn(ctx, TICKET.id, id) as Ticket | undefined

// プロジェクトのレーン（未分類の行は除く）・チケットタグの候補（id と名前）
const lanesOf = (project: Project): Candidate[] =>
  project.lanes.flatMap(l => (l.kind === "lane" ? [{ id: l.id, name: l.name }] : []))
const tagCandidates = (project: Project): Candidate[] => project.tags.map(t => ({ id: t.id, name: t.name }))

// レーン ref（id か名前。未分類は予約の unsorted）を id に決める。今のレーン current と同じ id ならそのまま通す（消したレーンのままでもよい）
const pickLane = (project: Project, ref: string, current?: string): Resolved =>
  ref === current ? { id: ref } : resolve(ref, lanesOf(project), "lane", UNSORTED)

// 並び refs（id か名前）を id の並びに決める。今の並び current にある id はそのまま通す（消した物のままでもよい）。ほかは pick で 1 つずつ決め、同じ物を 2 回は断る（twice は断りの文）
function pickAll(
  refs: readonly string[],
  current: readonly string[],
  pick: (ref: string) => Resolved,
  twice: string,
): { ids: string[] } | { declined: string } {
  const ids: string[] = []
  for (const ref of refs) {
    const found = current.includes(ref) ? { id: ref } : pick(ref)
    if ("declined" in found) return found
    ids.push(found.id)
  }
  return new Set(ids).size === ids.length ? { ids } : { declined: twice }
}

// タグ refs を id の並びに決める。新しく付けられるのは有効なタグだけ（今付いているタグ current は、無効になっていても、名前で指しても通す）
const pickTags = (project: Project, refs: readonly string[], current: readonly string[]) =>
  pickAll(
    refs,
    current,
    ref => {
      const enabled = tagCandidates({ ...project, tags: project.tags.filter(t => t.enabled) })
      const found = resolve(ref, tagCandidates(project), "tag", undefined, enabled)
      if ("declined" in found) return found
      return current.includes(found.id) || enabled.some(t => t.id === found.id)
        ? found
        : { declined: `the tag "${ref}" is not enabled in the project` }
    },
    "a tag is there twice",
  )

// 担当 refs（ワークルームの id か名前の並び）を id の並びに決める（消したワークルームも、今の担当にあれば通す）
const pickAssignees = (ctx: Records, refs: readonly string[], current: readonly string[]) =>
  pickAll(refs, current, ref => resolve(ref, workroomsOf(ctx), "workroom"), "an assignee is there twice")

// 完了のレーンへは、ticket-complete だけが入れる（担当を外す・チケット履歴を足すを一緒に行うため）
const DONE_LANE_REFUSAL = "the done lane is entered only with ticket-complete: complete the ticket"

// 担当に新しく入ったワークルームの AI への知らせ（行う者がワークルームの AI のときだけ返す。自分のワークルームには送らない。送り先に AI がいなければ送らないだけ）。
// rooms はワークルームの並び（送り先は名前で指す）。made は makeCurrent でカレントワークにしたワークルームで、送らない（作業が替わった常駐メッセージが言う）
function assignedMessages(
  actor: Actor,
  before: readonly string[],
  after: readonly string[],
  ticket: Ticket,
  project: Project,
  rooms: readonly { id: string; name: string }[],
  made: readonly string[],
): Payload[] {
  const own = workroomOfActor(actor)
  if (own === NO_WORKROOM) return []
  const label = ticketLabel(project.prefix, ticket.number)
  return after
    .filter(w => w !== own && !before.includes(w) && !made.includes(w))
    .flatMap(w => {
      const name = rooms.find(r => r.id === w)?.name
      return name === undefined ? [] : [{ w, name }]
    })
    .map(({ w, name }) => ({
      to: { workroom: name },
      text: `Your workroom was assigned to the ticket ${label} "${ticket.name}" (${ticket.id})${
        after[0] === w ? " as its lead" : ""
      }.`,
      noRecipient: "skip" as const,
    }))
}

// 担当に新しく入れたワークルームのカレントワークを、このチケットにする指定（makeCurrent。afterSwitch はそのあと始めるか待つか）
const MAKE_CURRENT_ARG = zod.enum(AFTER_SWITCH).optional()
const MAKE_CURRENT_TEXT =
  "To hand work to a workroom, assign it and write what you ask of it in the body: its AI is told (do not also send it a message). makeCurrent (only the administrator's AI and the user) also makes the ticket the current work of the workrooms newly added to its assignees, even when they have current work (that work stays assigned to them, as with ticket-start): start has their AI start it without waiting (also after its conversation is cleared), wait has it wait for the user's instructions (use wait when the user asked so). With makeCurrent, the ticket is moved to the first working lane when it is not in one; refused when the lane given is not a working lane, the project has no working lane, the ticket is completed, or no workroom is newly added to the assignees."

// makeCurrent のときの、レーンと、カレントワークを書く others（指定が無ければ lane のまま、others は空）。
// lane は指定が無いときのレーン、given は引数でレーンを指したか、added は担当に新しく入れたワークルーム
function makeCurrentFor(
  afterSwitch: AfterSwitch | undefined,
  ctx: Records & Pick<ActionContext, "actor">,
  project: Project,
  lane: string,
  given: boolean,
  ticket: string,
  added: readonly string[],
): { lane: string; others: ReturnType<typeof currentWorkSet>[] } | { declined: string } {
  if (afterSwitch === undefined) return { lane, others: [] }
  if (!isUser(ctx.actor) && !isAdminActor(ctx.actor, ctx))
    return { declined: "makeCurrent is only for the administrator's AI and the user: ask the administrator" }
  if (added.length === 0) return { declined: "makeCurrent needs a workroom newly added to the assignees" }
  if (given && !inWorkingLane(project, lane) && !inDoneLane(project, lane))
    return { declined: "with makeCurrent, give a working lane or leave lane out" }
  const working = laneToWorkOn(project, lane)
  if (typeof working !== "string") return working
  return { lane: working, others: added.map(w => currentWorkSet(w, ticket, afterSwitch)) }
}

// レーンを指さずに担当を before から after に変えたときの、チケットのレーン（変える前は lane）。
// 担当が新しく入ったら作業中のレーン（並びで最初）へ移す。作業中のレーン・完了のレーンにあるとき・作業中のレーンが無いときは lane のまま
function laneForNewAssignees(
  project: Project,
  lane: string,
  before: readonly string[],
  after: readonly string[],
): string {
  if (!after.some(w => !before.includes(w))) return lane
  if (inWorkingLane(project, lane) || inDoneLane(project, lane)) return lane
  return firstWorkingLane(project) ?? lane
}

export const TICKET_ADD = kit.defineAction({
  id: "ticket-add",
  title: "add ticket",
  aiDescription: `Add a ticket to the project (its id). name is up to 50 characters, body is markdown. lane is a lane of the project by its id or name (left out or the word unsorted: unsorted, but the first working lane, if any, when assignees are given), tags are enabled tags of the project by their ids or names (left out or empty: no tag; no tag twice), assignees are the workrooms by their ids or names, in order (the first is the lead; no workroom twice), priority is lowest, low, medium (the default), high or highest, volume (how much work it is) is xs, s, m, l or xl, or none (the default: not estimated yet). The done lane of the project cannot be chosen (tickets get there with ticket-complete). A lane that is named like the word unsorted is pointed at by its id. A refusal for a name that is not there lists the names and ids to choose from. Read the prompts of the lanes and the tags of the project (read_records) and follow them. Refused when the project is closed. A workroom other than yours that becomes an assignee is told by an AI message (matomezu sends it when an AI has joined that workroom; you do not). Returns the ticket's id and number, the number with the prefix of the project as label (such as M-0001), and the lane, the tags and the assignees as the ids they were taken for. ${MAKE_CURRENT_TEXT}`,
  target: TICKET.id,
  writes: [CURRENT_WORK.id],
  reads: (args, actor) => [
    { subject: PROJECT.id, id: args.project },
    ...(args.assignees?.length || args.makeCurrent ? [READS_WORKROOM_KEYS] : []),
    ...(args.makeCurrent ? [READS_ADMIN] : []),
    ...readsBy(actor),
  ],
  args: zod.strictObject({
    project: zod.string().min(1),
    name: zod.string().trim().min(1).max(TICKET_NAME_MAX),
    body: zod.string().optional(),
    lane: zod.string().min(1).optional(),
    tags: zod.array(zod.string().min(1)).optional(),
    assignees: zod.array(zod.string().min(1)).optional(),
    priority: zod.enum(PRIORITIES).optional(),
    volume: zod.enum(VOLUMES).optional(),
    makeCurrent: MAKE_CURRENT_ARG,
  }),
  run: (now, args, ctx) => {
    if (now !== "none") return null
    const project = projectOf(ctx, args.project)
    if (!project) return { declined: "the project is not there" }
    const picked = pickLane(project, args.lane ?? UNSORTED)
    if ("declined" in picked) return picked
    if (inDoneLane(project, picked.id)) return { declined: DONE_LANE_REFUSAL }
    const tags = pickTags(project, args.tags ?? [], [])
    if ("declined" in tags) return tags
    const assignees = pickAssignees(ctx, args.assignees ?? [], [])
    if ("declined" in assignees) return assignees
    const assumed = args.lane === undefined ? laneForNewAssignees(project, picked.id, [], assignees.ids) : picked.id
    const id = ctx.newId()
    const made = makeCurrentFor(args.makeCurrent, ctx, project, assumed, args.lane !== undefined, id, assignees.ids)
    if ("declined" in made) return made
    const lane = made.lane
    if (!ctx.number) return null
    const createdBy = byOf(ctx.actor, ctx)
    if (!createdBy) return { declined: "the workroom of the AI is not there" }
    const ticket: Ticket = {
      id,
      project: project.id,
      number: ctx.number(project.id),
      name: args.name,
      body: args.body ?? "",
      lane,
      priority: args.priority ?? PRIORITY_DEFAULT,
      volume: args.volume ?? VOLUME_DEFAULT,
      assignees: assignees.ids,
      createdAt: ctx.now,
      createdBy,
      updatedAt: ctx.now,
      tags: tags.ids,
    }
    const messages = assignedMessages(
      ctx.actor,
      [],
      ticket.assignees,
      ticket,
      project,
      workroomsOf(ctx),
      made.others.map(o => o.id),
    )
    return {
      next: ticket,
      ...(made.others.length > 0 ? { others: made.others } : {}),
      ...(messages.length > 0 ? { payloads: messages } : {}),
      result: {
        ticket: ticket.id,
        number: ticket.number,
        label: ticketLabel(project.prefix, ticket.number),
        lane: ticket.lane,
        tags: ticket.tags,
        assignees: ticket.assignees,
      },
    }
  },
})

// ticket-update の本文。body は丸ごと、bodyEdits は一部の置き換え、bodyAppend は末尾に足す。どれも無ければ undefined
function nextBody(
  now: string,
  args: { body?: string; bodyEdits?: { find: string; replace: string }[]; bodyAppend?: string },
): string | undefined | { declined: string } {
  if (args.body !== undefined && (args.bodyEdits || args.bodyAppend !== undefined))
    return { declined: "give body alone, or bodyEdits and bodyAppend without body" }
  if (args.body !== undefined) return args.body
  if (!args.bodyEdits && args.bodyAppend === undefined) return undefined
  let body = now
  for (const e of args.bodyEdits ?? []) {
    const at = body.indexOf(e.find)
    if (at < 0) return { declined: `the body has no ${JSON.stringify(e.find)}: read the ticket again` }
    if (body.indexOf(e.find, at + 1) >= 0)
      return { declined: `${JSON.stringify(e.find)} is in the body more than once: give more of the text around it` }
    body = body.slice(0, at) + e.replace + body.slice(at + e.find.length)
  }
  if (args.bodyAppend !== undefined) body += (body === "" || body.endsWith("\n") ? "" : "\n") + args.bodyAppend
  return body
}

export const TICKET_UPDATE = kit.defineAction({
  id: "ticket-update",
  title: "update ticket",
  aiDescription: `Change the name, the body, the priority, the volume (as in ticket-add), the lane, the tags or the assignees of the ticket named by on.record. tags is the whole new list of tags (empty: no tag). assignees is the whole new list of workrooms by their ids or names, in order (the first is the lead; no workroom twice, each a workroom that is there; a workroom that was removed stays on the ticket until the list is changed). The same rules as ticket-add apply to the lane and the tags, by their ids or names; a ticket cannot be moved into the done lane here (use ticket-complete), and a ticket in the done lane takes no assignees until it is moved out (a tag that is not enabled any more, or was removed, can stay on the ticket until the list is changed). Adding assignees without lane moves the ticket into the first working lane, if any, unless it is in one. The project of a ticket does not change. The time of the last change moves only when something changed. A workroom other than yours that becomes an assignee is told by an AI message (matomezu sends it when an AI has joined that workroom; you do not). To change only a part of the body, give bodyEdits instead of body: each find is a piece of text that is in the body exactly once and is replaced by its replace, in order (a find that is not there, or is there more than once, is refused and nothing changes; give more of the text around it). bodyAppend adds text at the end of the body, on a new line. When most of the body changes, send the whole body instead: it is shorter than the pieces. body is not given together with bodyEdits or bodyAppend. ${MAKE_CURRENT_TEXT}`,
  target: TICKET.id,
  // プロジェクトは、チケットが指す先なので書かない
  writes: [CURRENT_WORK.id],
  reads: args => [
    ...(args.assignees?.length || args.makeCurrent ? [READS_WORKROOM_KEYS] : []),
    ...(args.makeCurrent ? [READS_ADMIN] : []),
  ],
  args: zod.strictObject({
    name: zod.string().trim().min(1).max(TICKET_NAME_MAX).optional(),
    body: zod.string().optional(),
    bodyEdits: zod
      .array(zod.strictObject({ find: zod.string().min(1), replace: zod.string() }))
      .min(1)
      .optional(),
    bodyAppend: zod.string().min(1).optional(),
    priority: zod.enum(PRIORITIES).optional(),
    volume: zod.enum(VOLUMES).optional(),
    lane: zod.string().min(1).optional(),
    tags: zod.array(zod.string().min(1)).optional(),
    assignees: zod.array(zod.string().min(1)).optional(),
    makeCurrent: MAKE_CURRENT_ARG,
  }),
  run: (now, args, ctx) => {
    if (now === "none") return null
    const body = nextBody(now.body, args)
    if (typeof body === "object") return body
    const project = projectOf(ctx, now.project)
    if (!project) return { declined: "the project of the ticket is not there" }
    const picked = args.lane === undefined ? undefined : pickLane(project, args.lane, now.lane)
    if (picked && "declined" in picked) return picked
    if (picked && inDoneLane(project, picked.id) && !inDoneLane(project, now.lane))
      return { declined: DONE_LANE_REFUSAL }
    const tags = args.tags === undefined ? undefined : pickTags(project, args.tags, now.tags)
    if (tags && "declined" in tags) return tags
    const assignees = args.assignees === undefined ? undefined : pickAssignees(ctx, args.assignees, now.assignees)
    if (assignees && "declined" in assignees) return assignees
    const added = (assignees?.ids ?? []).filter(w => !now.assignees.includes(w))
    const assumed =
      picked?.id ?? (assignees ? laneForNewAssignees(project, now.lane, now.assignees, assignees.ids) : undefined)
    const made = makeCurrentFor(
      args.makeCurrent,
      ctx,
      project,
      assumed ?? now.lane,
      picked !== undefined,
      now.id,
      added,
    )
    if ("declined" in made) return made
    const lane = args.makeCurrent ? made.lane : assumed
    if (assignees && assignees.ids.length > 0 && inDoneLane(project, lane ?? now.lane))
      return {
        declined:
          "a ticket in the done lane has no assignees: take it out of the done lane first (change its lane), then assign",
      }
    const next: Ticket = {
      ...now,
      ...(assignees === undefined ? {} : { assignees: assignees.ids }),
      ...(args.name === undefined ? {} : { name: args.name }),
      ...(body === undefined ? {} : { body }),
      ...(args.priority === undefined ? {} : { priority: args.priority }),
      ...(args.volume === undefined ? {} : { volume: args.volume }),
      ...(lane === undefined ? {} : { lane }),
      ...(tags === undefined ? {} : { tags: tags.ids }),
    }
    const changed = (Object.keys(next) as (keyof Ticket)[]).some(
      k => JSON.stringify(next[k]) !== JSON.stringify(now[k]),
    )
    if (!changed) return { next: now, result: {} }
    const messages = assignedMessages(
      ctx.actor,
      now.assignees,
      next.assignees,
      next,
      project,
      workroomsOf(ctx),
      made.others.map(o => o.id),
    )
    return {
      next: { ...next, updatedAt: ctx.now },
      ...(made.others.length > 0 ? { others: made.others } : {}),
      ...(messages.length > 0 ? { payloads: messages } : {}),
      result: {},
    }
  },
})

export const TICKET_REMOVE = kit.defineAction({
  id: "ticket-remove",
  title: "remove ticket",
  aiDescription:
    "Remove the ticket named by on.record (only the user). Its number is not used again. The workrooms working on it have no current ticket any more.",
  target: TICKET.id,
  userOnly: true,
  args: zod.strictObject({}),
  run: now => {
    if (now === "none") return null
    return { next: "removed", result: {} }
  },
})

// チケットのロックを掛ける・外す（ロック中のチケットは、この 2 つのほかのアクションを断る。外せるのは利用者だけ）
export const TICKET_LOCK = kit.defineAction({
  id: "ticket-lock",
  title: "lock ticket",
  aiDescription:
    "Lock the ticket named by on.record: while locked it cannot be changed or removed (only the user can unlock it). Lines of its history can still be added.",
  lockSwitch: true,
  target: TICKET.id,
  args: zod.strictObject({}),
  run: now => (now === "none" || now.locked ? null : { next: { ...now, locked: true as const }, result: {} }),
})

export const TICKET_UNLOCK = kit.defineAction({
  id: "ticket-unlock",
  title: "unlock ticket",
  aiDescription: "Unlock the ticket named by on.record (only the user).",
  lockSwitch: true,
  userOnly: true,
  target: TICKET.id,
  args: zod.strictObject({}),
  run: now => {
    if (now === "none" || !now.locked) return null
    const { locked: _, ...rest } = now
    return { next: rest, result: {} }
  },
})
