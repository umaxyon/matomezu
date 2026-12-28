// チケットのアクション。チケットを足す・直すは AI も行え、チケットを消す（完了のレーンにある物だけ）・ロックを外すは利用者だけ
import { z as zod } from "zod"
import { type ActionContext, idRef, NO_RECORD, REMOVED } from "../../../plugin-api"
import { READS_ADMIN, READS_WORKROOM_KEYS } from "../../base"
import { byOf, type Records, readRecord, readsBy, workroomsOf } from "../by"
import { CURRENT_WORK, READS_CURRENT_WORK } from "../current-work/work"
import { kit } from "../kit"
import { inDoneLane, PROJECT, takesAssignees } from "../project"
import { projectOf } from "../project/actions"
import { KEPT_RELEASE_NOTE } from "../release-notes/kept"
import { createRow, HISTORY_SUBJECT, type HistoryWrite, moveRow } from "../ticket-history/rows"
import { currentWorkWritesFor, laneForNewAssignees, makeCurrentFor } from "./assignment"
import { ticketLabel } from "./label"
import { notifyMessages, OTHER_HOST_TEXT_MAX, pickNotify } from "./notify"
import { assigneeRefs, pickAssignees, pickLane, pickStory, pickTags, readsStories } from "./pick"
import {
  PRIORITIES,
  PRIORITY_DEFAULT,
  TICKET,
  TICKET_NAME_MAX,
  VOLUME_DEFAULT,
  VOLUMES,
  type WholeTicket,
} from "./ticket"

// アクションが読んだチケット（reads が id で答えた物）
export const ticketOf = (ctx: Records, id: string) => readRecord(ctx, TICKET, id)

// ストーリー無しにするときの、ticket-update の story の値
export const STORY_UNSET_ARG = "none"

// 完了のレーンへは、ticket-complete だけが入れる（担当を外す・チケット履歴を足すを一緒に行うため）
const DONE_LANE_REFUSAL = "the done lane is entered only with ticket-complete: complete the ticket"

// 担当に新しく入れたワークルームのカレントワークを、このチケットにする指定（makeCurrent）
const MAKE_CURRENT_ARG = zod.literal(true).optional()
// 待機指定するワークルーム（担当のうち、このチケットがカレントワークになったら AI が利用者の指示を待つ物。id か名前）
const WAITING_ARG = zod.array(idRef(zod.string().min(1))).optional()
const MAKE_CURRENT_TEXT =
  "To hand work to a workroom, assign it and write what you ask of it in the body: its AI is told (do not also send it a message). When the ticket becomes a workroom's current work (now or later, in whatever way), its AI starts it without waiting, unless the workroom is in waitingAssignees: then its AI waits for the user's instructions (also after its conversation is cleared), once. waitingAssignees are workrooms among the assignees, by their ids or names (use it when the user asked to wait, or when you assign your own workroom to a ticket to be done later); an AI other than the administrator's sets it only for its own workroom. Refused for a workroom whose current work is already the ticket. makeCurrent: true (only the administrator's AI and the user) also makes the ticket the current work of the workrooms newly added to its assignees now, even when they have current work (that work stays assigned to them, as with ticket-start). With makeCurrent and lane left out (ticket-update), the ticket is moved to the working lane when it is not in it; refused when the lane given is not the working lane, the project has no working lane, the ticket is completed, or no workroom is newly added to the assignees."

// id を id にした新しいチケットと、その起票の履歴の行。レーン・タグ・ストーリーが在るかと、担当を付けられるかは、呼ぶ側が確かめる
export function newTicket(
  ctx: Pick<ActionContext, "newId" | "now">,
  id: string,
  given: Pick<WholeTicket, "project" | "number" | "name" | "lane" | "createdBy"> &
    Partial<Pick<WholeTicket, "body" | "priority" | "volume" | "assignees" | "tags" | "story">>,
): { ticket: WholeTicket; created: HistoryWrite } {
  const ticket: WholeTicket = {
    id,
    project: given.project,
    number: given.number,
    name: given.name,
    body: given.body ?? "",
    lane: given.lane,
    priority: given.priority ?? PRIORITY_DEFAULT,
    volume: given.volume ?? VOLUME_DEFAULT,
    assignees: given.assignees ?? [],
    createdAt: ctx.now,
    createdBy: given.createdBy,
    updatedAt: ctx.now,
    tags: given.tags ?? [],
    ...(given.story === undefined ? {} : { story: given.story }),
  }
  return { ticket, created: createRow({ id: ctx.newId(), ticket: id, at: ctx.now, by: given.createdBy }, ticket) }
}

export const TICKET_ADD = kit.defineAction({
  id: "ticket-add",
  title: "add ticket",
  aiDescription: `Add a ticket to the project (its id). name is up to 50 characters, body is markdown. lane is a lane of the project by its id or name, or the word unsorted, tags are enabled tags of the project by their ids or names (left out or empty: no tag; no tag twice), story is a story of the project that is not closed, by its id, its label (such as S01) or its name (left out: no story), assignees are the workrooms by their ids or names, in order (the first is the lead; no workroom twice), priority is lowest, low, medium (the default), high or highest, volume (how much work it is) is xs, s, m, l or xl, or none (the default: not estimated yet). The done lane of the project cannot be chosen (tickets get there with ticket-complete). A lane that is named like the word unsorted is pointed at by its id. A refusal for a name that is not there lists the names and ids to choose from (for a lane, also its prompt). Read the prompts of the lanes and the tags of the project (read_records) and follow them. When adding a ticket, also list the stories of the project (read_records with where project alone: the list leaves the closed ones out and shows each story's prompt) and give story the one whose prompt the ticket fits; for a story with no prompt, read its body (its aim) to judge. When none fits, leave story out. Refused when the project is closed. matomezu tells the AIs of the workrooms that become or stop being assignees, and the administrator's AI, of the change (you do not). Returns the ticket's id and number, the number with the prefix of the project as label (such as M-0001), and the lane, the tags, the story and the assignees as the ids they were taken for. ${MAKE_CURRENT_TEXT}`,
  target: TICKET.id,
  writes: [CURRENT_WORK.id, HISTORY_SUBJECT],
  reads: (args, actor) => [
    { subject: PROJECT.id, id: args.project },
    ...(args.story === undefined ? [] : [readsStories(args.project)]),
    ...(args.assignees?.length || args.makeCurrent || args.waitingAssignees ? [READS_WORKROOM_KEYS] : []),
    ...(args.makeCurrent || args.waitingAssignees ? [READS_ADMIN, READS_CURRENT_WORK] : []),
    ...readsBy(actor),
  ],
  args: zod.strictObject({
    project: idRef(zod.string().min(1)),
    name: zod.string().trim().min(1).max(TICKET_NAME_MAX),
    body: zod.string().optional(),
    lane: zod.string().min(1),
    tags: zod.array(zod.string().min(1)).optional(),
    story: idRef(zod.string().min(1)).optional(),
    assignees: zod.array(idRef(zod.string().min(1))).optional(),
    priority: zod.enum(PRIORITIES).optional(),
    volume: zod.enum(VOLUMES).optional(),
    makeCurrent: MAKE_CURRENT_ARG,
    waitingAssignees: WAITING_ARG,
  }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this adds a new ticket: leave on out" }
    const project = projectOf(ctx, args.project)
    if (project === NO_RECORD) return { declined: "the project is not there" }
    const picked = pickLane(project, args.lane)
    if ("declined" in picked) return picked
    if (inDoneLane(project, picked.id)) return { declined: DONE_LANE_REFUSAL }
    const tags = pickTags(project, args.tags ?? [], [])
    if ("declined" in tags) return tags
    const story = args.story === undefined ? undefined : pickStory(ctx, project, args.story)
    if (story && "declined" in story) return story
    const assignees = pickAssignees(ctx, args.assignees ?? [], [])
    if ("declined" in assignees) return assignees
    const id = ctx.newId()
    const made = makeCurrentFor(
      args.makeCurrent,
      ctx,
      project,
      picked.id,
      "with makeCurrent, give the working lane",
      assignees.ids,
    )
    if ("declined" in made) return made
    const others = currentWorkWritesFor(ctx, id, args.waitingAssignees, assignees.ids, made.rooms)
    if ("declined" in others) return others
    const lane = made.lane
    if (!ctx.number) return { declined: "no ticket number is given to this action" }
    const createdBy = byOf(ctx.actor, ctx)
    if (!createdBy) return { declined: "the workroom of the AI is not there" }
    const { ticket, created } = newTicket(ctx, id, {
      project: project.id,
      number: ctx.number(project.id),
      name: args.name,
      body: args.body,
      lane,
      priority: args.priority,
      volume: args.volume,
      assignees: assignees.ids,
      createdBy,
      tags: tags.ids,
      story: story?.id,
    })
    return {
      next: ticket,
      others: [...others, created],
      result: {
        ticket: ticket.id,
        number: ticket.number,
        label: ticketLabel(project.prefix, ticket.number),
        lane: ticket.lane,
        tags: ticket.tags,
        ...(ticket.story === undefined ? {} : { story: ticket.story }),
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
  aiDescription: `Change the ticket named by on.record. Only what is given changes. name, body, priority, volume, lane, tags, story, assignees, waitingAssignees and makeCurrent are as in ticket-add, with its rules (read ticket-add: handing work to a workroom, waiting and makeCurrent are told there), and these differences. tags and assignees are the whole new lists (empty tags: no tag). To add workrooms at the end of the assignees, give assigneesAdd (refused when one of them is an assignee already), and to take some off, give assigneesRemove (refused when one of them is not an assignee), each a list of workrooms by their ids or names, instead of assignees: they do not overwrite a change made at the same time by someone else. Give only one of the three. story none takes the ticket out of its story (a story named none is pointed at by its id or label). waitingAssignees is the whole new list of the waiting marks of this ticket (left out: they do not change; the marks are waitTickets in current-work). A story that was closed or removed, a tag that is not enabled any more or was removed, and a workroom that was removed can stay on the ticket until the story or that list is changed. The done lane cannot be chosen (use ticket-complete), moving the ticket out of the done lane removes its line of the release notes (releaseNote), and a ticket in the done lane takes no assignees until it is moved out. Adding assignees without lane moves the ticket into the working lane, if any. The project of a ticket does not change. The time of the last change moves only when something changed. To change only a part of the body, give bodyEdits instead of body: each find is a piece of text that is in the body exactly once and is replaced by its replace, in order (a find that is not there, or is there more than once, is refused and nothing changes; give more of the text around it). bodyAppend adds text at the end of the body, on a new line: an AI writes there what belongs to the ticket (what was decided and why, what was promised, what it found), when it happens and when it leaves the ticket. notify (only with bodyAppend, only by the AI of a workroom) names workrooms whose AIs are told what you appended, in the same write, as a message from you (they can answer with send_message): a workroom of this host by its id or name (not your own), or a workroom of a paired host as { workroom: its name, host: the host's alias, as in send_message }. One that has no AI in it now, or with which your messages are over the rally limit, is not told, and the answer's notice says so; the others are told. To another host, the message carries the ticket's number and name but not its id, and it is carried after the write: when it is not delivered, matomezu tells you. The change is refused, and nothing is written, when the host's alias names no paired host, or the message to another host is longer than it takes (${OTHER_HOST_TEXT_MAX} characters, with the line before what you appended). When most of the body changes, send the whole body instead: it is shorter than the pieces. body is not given together with bodyEdits or bodyAppend.`,
  target: TICKET.id,
  // プロジェクトは、チケットが指す先なので書かない
  writes: [CURRENT_WORK.id, HISTORY_SUBJECT],
  reads: (args, actor) => [
    ...(args.story === undefined || args.story === STORY_UNSET_ARG ? [] : [readsStories()]),
    ...(args.assignees?.length ||
    args.assigneesAdd?.length ||
    args.assigneesRemove?.length ||
    args.makeCurrent ||
    args.waitingAssignees ||
    args.notify
      ? [READS_WORKROOM_KEYS]
      : []),
    ...(args.makeCurrent || args.waitingAssignees ? [READS_ADMIN, READS_CURRENT_WORK] : []),
    ...readsBy(actor),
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
    story: idRef(zod.string().min(1)).optional(),
    assignees: zod.array(idRef(zod.string().min(1))).optional(),
    assigneesAdd: zod
      .array(idRef(zod.string().min(1)))
      .min(1)
      .optional(),
    assigneesRemove: zod
      .array(idRef(zod.string().min(1)))
      .min(1)
      .optional(),
    makeCurrent: MAKE_CURRENT_ARG,
    waitingAssignees: WAITING_ARG,
    notify: zod
      .array(
        zod.union([
          idRef(zod.string().min(1)),
          zod.strictObject({ workroom: zod.string().min(1), host: zod.string().min(1) }),
        ]),
      )
      .min(1)
      .optional(),
  }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the ticket to change with on.record" }
    const body = nextBody(now.body, args)
    if (typeof body === "object") return body
    const notify = args.notify === undefined ? undefined : pickNotify(ctx, args.notify, args.bodyAppend)
    if (notify && "declined" in notify) return notify
    const project = projectOf(ctx, now.project)
    if (project === NO_RECORD) return { declined: "the project of the ticket is not there" }
    const picked = args.lane === undefined ? undefined : pickLane(project, args.lane, now.lane)
    if (picked && "declined" in picked) return picked
    if (picked && inDoneLane(project, picked.id) && !inDoneLane(project, now.lane))
      return { declined: DONE_LANE_REFUSAL }
    const tags = args.tags === undefined ? undefined : pickTags(project, args.tags, now.tags)
    if (tags && "declined" in tags) return tags
    const story =
      args.story === undefined || args.story === STORY_UNSET_ARG
        ? undefined
        : pickStory(ctx, project, args.story, now.story)
    if (story && "declined" in story) return story
    const refs = assigneeRefs(ctx, args, now.assignees)
    if (refs && "declined" in refs) return refs
    const assignees = refs === undefined ? undefined : pickAssignees(ctx, refs, now.assignees)
    if (assignees && "declined" in assignees) return assignees
    const added = (assignees?.ids ?? []).filter(w => !now.assignees.includes(w))
    const assumed =
      picked?.id ?? (assignees ? laneForNewAssignees(project, now.lane, now.assignees, assignees.ids) : undefined)
    const made = makeCurrentFor(
      args.makeCurrent,
      ctx,
      project,
      assumed ?? now.lane,
      picked === undefined ? undefined : "with makeCurrent, give the working lane or leave lane out",
      added,
    )
    if ("declined" in made) return made
    const lane = args.makeCurrent ? made.lane : assumed
    if (assignees && assignees.ids.length > 0 && !takesAssignees(project, lane ?? now.lane))
      return {
        declined:
          "a ticket in the done lane has no assignees: take it out of the done lane first (change its lane), then assign",
      }
    // 完了のレーンから出すと、リリースノートの状態と閉じた時点を外す（どちらも完了しているチケットだけが持つ）
    const leavesDone = lane !== undefined && inDoneLane(project, now.lane) && !inDoneLane(project, lane)
    const { story: _story, releaseNote, completedAt, ...rest } = now
    const nextStory = args.story === STORY_UNSET_ARG ? undefined : (story?.id ?? now.story)
    const next: WholeTicket = {
      ...rest,
      ...(releaseNote === undefined || leavesDone ? {} : { releaseNote }),
      ...(completedAt === undefined || leavesDone ? {} : { completedAt }),
      ...(nextStory === undefined ? {} : { story: nextStory }),
      ...(assignees === undefined ? {} : { assignees: assignees.ids }),
      ...(args.name === undefined ? {} : { name: args.name }),
      ...(body === undefined ? {} : { body }),
      ...(args.priority === undefined ? {} : { priority: args.priority }),
      ...(args.volume === undefined ? {} : { volume: args.volume }),
      ...(lane === undefined ? {} : { lane }),
      ...(tags === undefined ? {} : { tags: tags.ids }),
    }
    // 外した項目（ストーリー無しにした story）も数えるため、前とあとの両方の項目を比べる
    const changed = ([...new Set([...Object.keys(next), ...Object.keys(now)])] as (keyof WholeTicket)[]).some(
      k => JSON.stringify(next[k]) !== JSON.stringify(now[k]),
    )
    const others = currentWorkWritesFor(ctx, now.id, args.waitingAssignees, next.assignees, made.rooms)
    if ("declined" in others) return others
    // 待機指定はカレントワークに持つので、それだけを変えたらチケットは変えない（更新の時刻も動かさない）
    if (!changed) return { next: now, ...(others.length > 0 ? { others } : {}), result: {} }
    const messages =
      notify && args.bodyAppend !== undefined
        ? notifyMessages(notify, args.bodyAppend, next, project, workroomsOf(ctx))
        : []
    // レーンか担当が変わったら、移動の行を 1 行（書いた者を写せないときは、行を書く変更だけを断る）
    const by = byOf(ctx.actor, ctx)
    const moved = moveRow({ id: ctx.newId(), ticket: now.id, at: ctx.now, by: by ?? { kind: "user" } }, now, next)
    if (moved && !by) return { declined: "the workroom of the AI is not there" }
    const writes = moved ? [...others, moved] : others
    return {
      next: { ...next, updatedAt: ctx.now },
      ...(writes.length > 0 ? { others: writes } : {}),
      ...(messages.length > 0 ? { payloads: messages } : {}),
      result: {},
    }
  },
})

export const TICKET_REMOVE = kit.defineAction({
  id: "ticket-remove",
  title: "remove ticket",
  aiDescription:
    "Remove the completed ticket named by on.record (only the user), with its ticket history and its worker book. Its number is not used again. When its line of the release notes is written, releaseNoteLine tells whether the line stays in the release notes (keep: the line is kept as a record of its own, made in the same write) or goes with the ticket (remove); it is refused without releaseNoteLine then.",
  target: TICKET.id,
  writes: [KEPT_RELEASE_NOTE.id],
  userOnly: true,
  args: zod.strictObject({ releaseNoteLine: zod.enum(["keep", "remove"]).optional() }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the ticket to remove with on.record" }
    const project = projectOf(ctx, now.project)
    if (project === NO_RECORD || !inDoneLane(project, now.lane))
      return { declined: "complete the ticket before removing it" }
    if (now.releaseNote?.state !== "written") return { next: REMOVED, result: {} }
    if (args.releaseNoteLine === undefined)
      return { declined: "its line of the release notes is written: give releaseNoteLine keep or remove" }
    if (args.releaseNoteLine === "remove") return { next: REMOVED, result: {} }
    const id = ctx.newId()
    const kept = {
      id,
      project: now.project,
      number: now.number,
      at: now.completedAt ?? now.updatedAt,
      ...(now.story === undefined ? {} : { story: now.story }),
      text: now.releaseNote.text,
    }
    return { next: REMOVED, others: [{ subject: KEPT_RELEASE_NOTE.id, id, record: kept }], result: {} }
  },
})

// チケットのロックを掛ける・外す（ロック中のチケットは、この 2 つのほかのアクションを断る。外せるのは利用者だけ）
export const TICKET_LOCK = kit.defineAction({
  id: "ticket-lock",
  title: "lock ticket",
  aiDescription:
    "Lock the ticket named by on.record: while locked it cannot be changed or removed (only the user can unlock it).",
  lockSwitch: true,
  target: TICKET.id,
  args: zod.strictObject({}),
  run: now => {
    if (now === NO_RECORD) return { declined: "name the ticket to lock with on.record" }
    if (now.locked) return { declined: "the ticket is locked already" }
    return { next: { ...now, locked: true as const }, result: {} }
  },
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
    if (now === NO_RECORD) return { declined: "name the ticket to unlock with on.record" }
    if (!now.locked) return { declined: "the ticket is not locked" }
    const { locked: _, ...rest } = now
    return { next: rest, result: {} }
  },
})
