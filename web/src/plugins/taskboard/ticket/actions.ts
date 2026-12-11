// チケットのアクション。チケットを足す・直すは AI も行え、チケットを消す・ロックを外すは利用者だけ
import { z as zod } from "zod"
import {
  type ActionContext,
  idInText,
  idRef,
  isUser,
  NO_RECORD,
  NO_WORKROOM,
  REMOVED,
  type WorkroomPayload,
  workroomOfActor,
} from "../../../plugin-api"
import { isAdminActor, READS_ADMIN, READS_WORKROOM_KEYS } from "../../base"
import { byOf, type Records, readRecord, readsBy, workroomsOf } from "../by"
import {
  CURRENT_WORK,
  type CurrentWork,
  currentWorksOf,
  currentWorkWrite,
  READS_CURRENT_WORK,
  switchedWork,
  withWaitTickets,
} from "../current-work/work"
import { kit } from "../kit"
import {
  firstWorkingLane,
  inDoneLane,
  inWorkingLane,
  laneToWorkOn,
  PROJECT,
  type Project,
  sameName,
  takesAssignees,
  UNSORTED,
} from "../project"
import { projectOf } from "../project/actions"
import { STORY, storyLabel } from "../story"
import { createRow, HISTORY_SUBJECT, moveRow } from "../ticket-history/rows"
import { ticketLabel } from "./label"
import { type Candidate, namesAndIds, type Resolved, resolve } from "./resolve"
import { PRIORITIES, PRIORITY_DEFAULT, TICKET, TICKET_NAME_MAX, type Ticket, VOLUME_DEFAULT, VOLUMES } from "./ticket"

// アクションが読んだチケット（reads が id で答えた物）
export const ticketOf = (ctx: Records, id: string) => readRecord(ctx, TICKET, id)

// プロジェクトのレーン（未分類の行は除く）・チケットタグの候補（id と名前）
const lanesOf = (project: Project): Candidate[] =>
  project.lanes.flatMap(l => (l.kind === "lane" ? [{ id: l.id, name: l.name }] : []))
const tagCandidates = (project: Project): Candidate[] => project.tags.map(t => ({ id: t.id, name: t.name }))

// 選べるレーンの文（断りに添える）: 1 レーン 1 行に「名前 (id): prompt」（prompt が空なら「名前 (id)」）、最後に unsorted。完了のレーンは選べないので並べない
function laneChoices(project: Project): string {
  const lines = project.lanes.flatMap(l =>
    l.kind === "lane" && l.id !== project.doneLane
      ? [`- ${l.name} (${l.id})${l.prompt.trim() === "" ? "" : `: ${l.prompt.trim().replace(/\s*\n\s*/g, " ")}`}`]
      : [],
  )
  return `choose one of these lanes (name (id): prompt):\n${[...lines, `- ${UNSORTED}`].join("\n")}`
}

// レーン ref（id か名前。未分類は予約の unsorted）を id に決める。今のレーン current と同じ id ならそのまま通す（消したレーンのままでもよい）
const pickLane = (project: Project, ref: string, current?: string): Resolved =>
  ref === current ? { id: ref } : resolve(ref, lanesOf(project), "lane", UNSORTED, laneChoices(project))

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
      const found = resolve(ref, tagCandidates(project), "tag", undefined, namesAndIds(enabled))
      if ("declined" in found) return found
      return current.includes(found.id) || enabled.some(t => t.id === found.id)
        ? found
        : { declined: `the tag "${ref}" is not enabled in the project` }
    },
    "a tag is there twice",
  )

// ストーリーを指すときに読む、ストーリーの索引キー（プロジェクトの物だけを候補にする。チケットを直すときは、チケットのプロジェクトを reads の引数〈on はチケットの id〉から引けないので全部を読み、プロジェクトで分ける）
const readsStories = (project?: string) => ({
  subject: STORY.id,
  where: project === undefined ? [] : [{ key: "project" as const, eq: project }],
  keysOnly: true as const,
})

// ストーリー無しにするときの、ticket-update の story の値
export const STORY_UNSET_ARG = "none"

// ストーリー ref（id・番号の見せ方〈S01〉・名前）を、プロジェクト project のストーリーの id に決める。今のストーリー current と同じ id ならそのまま通す（閉じたストーリーのままでもよい）。
// 新しく入れられるのは閉じていないストーリーだけ
function pickStory(ctx: Records, project: Project, ref: string, current?: string): Resolved {
  if (ref === current) return { id: ref }
  const stories = Object.entries(ctx.keys?.[STORY.id] ?? {})
    .filter(([, k]) => k.project === project.id)
    .map(([id, k]) => ({ id, number: Number(k.number), name: String(k.name ?? ""), closed: k.closed === 1 }))
    .sort((a, b) => a.number - b.number)
  const byLabel = stories.find(s => sameName(storyLabel(project.storyPrefix, s.number), ref, true))
  const found = byLabel ? { id: byLabel.id } : resolve(ref, stories, "story")
  if ("declined" in found) return found
  return stories.find(s => s.id === found.id)?.closed
    ? { declined: `the story "${ref}" is closed: no ticket can be put into it` }
    : found
}

// 担当 refs（ワークルームの id か名前の並び）を id の並びに決める（今の担当にある id はそのまま通す）
const pickAssignees = (ctx: Records, refs: readonly string[], current: readonly string[]) =>
  pickAll(refs, current, ref => resolve(ref, workroomsOf(ctx), "workroom"), "an assignee is there twice")

// ticket-update の担当の引数（担当の並びの全部 assignees か、1 つ足す assigneeAdd か、1 つ外す assigneeRemove）を、変えたあとの担当 refs の並びにした物（変えなければ undefined）。
// current は今の担当。足すのは並びの最後へ。外すのは今の担当の 1 つ（今の担当の id でも外せる）
function assigneeRefs(
  ctx: Records,
  args: {
    assignees?: readonly string[] | undefined
    assigneeAdd?: string | undefined
    assigneeRemove?: string | undefined
  },
  current: readonly string[],
): readonly string[] | undefined | { declined: string } {
  const given = [args.assignees, args.assigneeAdd, args.assigneeRemove].filter(a => a !== undefined)
  if (given.length > 1) return { declined: "give only one of assignees, assigneeAdd and assigneeRemove" }
  if (args.assigneeAdd !== undefined) {
    const found = resolve(args.assigneeAdd, workroomsOf(ctx), "workroom")
    if ("declined" in found) return found
    if (current.includes(found.id)) return { declined: `"${args.assigneeAdd}" is already an assignee of the ticket` }
    return [...current, found.id]
  }
  if (args.assigneeRemove !== undefined) {
    const ref = args.assigneeRemove
    const found = current.includes(ref) ? { id: ref } : resolve(ref, workroomsOf(ctx), "workroom")
    if ("declined" in found) return found
    if (!current.includes(found.id)) return { declined: `"${ref}" is not an assignee of the ticket` }
    return current.filter(w => w !== found.id)
  }
  return args.assignees
}

// ほかのホストへ運ぶワークルーム宛ての文の字数の上限（常駐の上限 internal/aiwire の MessageTextMax の写し。超えると常駐が書き込みを断る）
export const OTHER_HOST_TEXT_MAX = 4000

// 本文に足すときに知らせる、ほかのホストのワークルーム（名前とホストエイリアス）
interface OtherHostRoom {
  workroom: string
  host: string
}

// 本文に足すときに知らせる先: このホストのワークルームの id の並びと、ほかのホストのワークルームの並び
interface NotifyTargets {
  ids: string[]
  others: OtherHostRoom[]
}

// 本文に足すときに知らせるワークルーム refs（このホストは id か名前、ほかのホストはワークルームの名前とホストエイリアスの組）を決める。
// 行う者がワークルームの AI で、本文に足すとき（bodyAppend）だけ受ける。自分のワークルームと、同じ先を 2 度は断る（ほかのホストのワークルームは、そのホストが確かめる）
function pickNotify(
  ctx: Records & Pick<ActionContext, "actor">,
  refs: readonly (string | OtherHostRoom)[],
  bodyAppend: string | undefined,
): NotifyTargets | { declined: string } {
  if (bodyAppend === undefined) return { declined: "notify is given only with bodyAppend" }
  const own = workroomOfActor(ctx.actor)
  if (own === NO_WORKROOM) return { declined: "notify is given only by the AI of a workroom" }
  const twice = "a workroom is in notify twice"
  const picked = pickAll(
    refs.filter(r => typeof r === "string"),
    [],
    ref => resolve(ref, workroomsOf(ctx), "workroom"),
    twice,
  )
  if ("declined" in picked) return picked
  if (picked.ids.includes(own)) return { declined: "notify names your own workroom: leave it out" }
  const others = refs.filter(r => typeof r !== "string")
  const keys = new Set(others.map(o => JSON.stringify([o.host, o.workroom])))
  return keys.size === others.length ? { ids: picked.ids, others } : { declined: twice }
}

// 完了のレーンへは、ticket-complete だけが入れる（担当を外す・チケット履歴を足すを一緒に行うため）
const DONE_LANE_REFUSAL = "the done lane is entered only with ticket-complete: complete the ticket"

// 知らせの文でチケットを指す形: 番号 "名前"（ほかのホストへの文はこれだけ。そのホストでは id を引けないので）
const ticketTitle = (ticket: Ticket, project: Project) =>
  `${ticketLabel(project.prefix, ticket.number)} "${ticket.name}"`

// 知らせの文でチケットを指す形: 番号 "名前" (id)
const ticketRef = (ticket: Ticket, project: Project) => `${ticketTitle(ticket, project)} (${idInText(ticket.id)})`

// 本文に足した文 appended を、名指したワークルーム notify の AI へ知らせる 1 通ずつ。このホストの送り先に AI がいなければ、その 1 通だけ送らずに、書いた AI への結果の知らせに載せる（report）。
// ほかのホストへの文には、チケットの id を載せない（そのホストでは引けないので、番号と名前だけ）
function notifyMessages(
  notify: NotifyTargets,
  appended: string,
  ticket: Ticket,
  project: Project,
  rooms: readonly { id: string; name: string }[],
): WorkroomPayload[] {
  const names = notify.ids.flatMap(w => rooms.find(r => r.id === w)?.name ?? [])
  const text = (ref: string) => `This was appended to the body of the ticket ${ref}, naming your workroom:\n${appended}`
  return [
    ...names.map(name => ({
      to: { workroom: name },
      text: text(ticketRef(ticket, project)),
      noRecipient: "report" as const,
    })),
    ...notify.others.map(o => ({
      to: { workroom: o.workroom, host: o.host },
      text: text(ticketTitle(ticket, project)),
    })),
  ]
}

// 担当に新しく入れたワークルームのカレントワークを、このチケットにする指定（makeCurrent）
const MAKE_CURRENT_ARG = zod.literal(true).optional()
// 待機指定するワークルーム（担当のうち、このチケットがカレントワークになったら AI が利用者の指示を待つ物。id か名前）
const WAITING_ARG = zod.array(idRef(zod.string().min(1))).optional()
const MAKE_CURRENT_TEXT =
  "To hand work to a workroom, assign it and write what you ask of it in the body: its AI is told (do not also send it a message). When the ticket becomes a workroom's current work (now or later, in whatever way), its AI starts it without waiting, unless the workroom is in waitingAssignees: then its AI waits for the user's instructions (also after its conversation is cleared), once. waitingAssignees are workrooms among the assignees, by their ids or names (use it when the user asked to wait, or when you assign your own workroom to a ticket to be done later); an AI other than the administrator's sets it only for its own workroom. Refused for a workroom whose current work is already the ticket. makeCurrent: true (only the administrator's AI and the user) also makes the ticket the current work of the workrooms newly added to its assignees now, even when they have current work (that work stays assigned to them, as with ticket-start). With makeCurrent and lane left out (ticket-update), the ticket is moved to the first working lane when it is not in one; refused when the lane given is not a working lane, the project has no working lane, the ticket is completed, or no workroom is newly added to the assignees."

// makeCurrent のときの、レーンと、カレントワークをこのチケットにするワークルーム（指定が無ければ lane のまま、ワークルームは無し）。
// lane は指定が無いときのレーン、notWorking は引数でレーンを指したときの、作業中のレーンでないときの断りの文（指していなければ undefined）、added は担当に新しく入れたワークルーム
function makeCurrentFor(
  makeCurrent: true | undefined,
  ctx: Records & Pick<ActionContext, "actor">,
  project: Project,
  lane: string,
  notWorking: string | undefined,
  added: readonly string[],
): { lane: string; rooms: readonly string[] } | { declined: string } {
  if (makeCurrent === undefined) return { lane, rooms: [] }
  if (!isUser(ctx.actor) && !isAdminActor(ctx.actor, ctx))
    return { declined: "makeCurrent is only for the administrator's AI and the user: ask the administrator" }
  if (added.length === 0) return { declined: "makeCurrent needs a workroom newly added to the assignees" }
  if (notWorking !== undefined && !inWorkingLane(project, lane) && !inDoneLane(project, lane))
    return { declined: notWorking }
  const working = laneToWorkOn(project, lane)
  if (typeof working !== "string") return working
  return { lane: working, rooms: added }
}

// 待機指定（waitingAssignees の refs。無ければ変えない）と makeCurrent（rooms をこのチケットにする）の、カレントワークの書き込み（ワークルームごとに 1 件）。
// ticket はチケットの id、assignees は変えたあとの担当、works は読んだカレントワーク。
// 担当でないワークルーム・カレントワークが既にこのチケットのワークルームに新しく付けるのは断る。管理者の AI と利用者でなければ、自分のワークルームのほかの印を変えると断る
function currentWorkWritesFor(
  ctx: Records & Pick<ActionContext, "actor">,
  ticket: string,
  refs: readonly string[] | undefined,
  assignees: readonly string[],
  rooms: readonly string[],
): ReturnType<typeof currentWorkWrite>[] | { declined: string } {
  const works = currentWorksOf(ctx)
  const prev = (room: string): CurrentWork | undefined => works.find(w => w.id === room)
  const next = new Map<string, CurrentWork>()
  if (refs !== undefined) {
    const picked = pickAll(refs, [], ref => resolve(ref, workroomsOf(ctx), "workroom"), "a workroom is there twice")
    if ("declined" in picked) return picked
    if (picked.ids.some(w => !assignees.includes(w)))
      return { declined: "waitingAssignees are workrooms among the assignees" }
    const own = workroomOfActor(ctx.actor)
    const anyRoom = isUser(ctx.actor) || isAdminActor(ctx.actor, ctx)
    for (const room of assignees) {
      const was = prev(room)
      const marked = was?.waitTickets?.includes(ticket) ?? false
      const wanted = picked.ids.includes(room)
      if (marked === wanted) continue
      if (!anyRoom && room !== own)
        return {
          declined:
            "only the administrator's AI and the user set waitingAssignees for other workrooms: an AI sets it only for its own workroom",
        }
      if (wanted && was?.ticket === ticket)
        return {
          declined: "the ticket is already the current work of a workroom in waitingAssignees: it cannot wait now",
        }
      const waits = was?.waitTickets ?? []
      next.set(room, withWaitTickets(room, was, wanted ? [...waits, ticket] : waits.filter(t => t !== ticket)))
    }
  }
  for (const room of rooms) next.set(room, switchedWork(room, ticket, next.get(room) ?? prev(room)))
  return [...next.values()].map(currentWorkWrite)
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
      "with makeCurrent, give a working lane",
      assignees.ids,
    )
    if ("declined" in made) return made
    const others = currentWorkWritesFor(ctx, id, args.waitingAssignees, assignees.ids, made.rooms)
    if ("declined" in others) return others
    const lane = made.lane
    if (!ctx.number) return { declined: "no ticket number is given to this action" }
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
      ...(story === undefined ? {} : { story: story.id }),
    }
    const created = createRow({ id: ctx.newId(), ticket: id, at: ctx.now, by: createdBy }, ticket)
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
  aiDescription: `Change the ticket named by on.record. Only what is given changes. name, body, priority, volume, lane, tags, story, assignees, waitingAssignees and makeCurrent are as in ticket-add, with its rules (read ticket-add: handing work to a workroom, waiting and makeCurrent are told there), and these differences. tags and assignees are the whole new lists (empty tags: no tag). To add one workroom at the end of the assignees, give assigneeAdd (refused when it is an assignee already), and to take one off, give assigneeRemove (refused when it is not an assignee), each by its id or name, instead of assignees: they do not overwrite a change made at the same time by someone else. Give only one of the three. story none takes the ticket out of its story (a story named none is pointed at by its id or label). waitingAssignees is the whole new list of the waiting marks of this ticket (left out: they do not change; the marks are waitTickets in current-work). A story that was closed or removed, a tag that is not enabled any more or was removed, and a workroom that was removed can stay on the ticket until the story or that list is changed. The done lane cannot be chosen (use ticket-complete), moving the ticket out of the done lane removes its line of the release notes (releaseNote), and a ticket in the done lane takes no assignees until it is moved out. Adding assignees without lane moves the ticket into the first working lane, if any, unless it is in one. The project of a ticket does not change. The time of the last change moves only when something changed. To change only a part of the body, give bodyEdits instead of body: each find is a piece of text that is in the body exactly once and is replaced by its replace, in order (a find that is not there, or is there more than once, is refused and nothing changes; give more of the text around it). bodyAppend adds text at the end of the body, on a new line: an AI writes there what belongs to the ticket (what was decided and why, what was promised, what it found), when it happens and when it leaves the ticket. notify (only with bodyAppend, only by the AI of a workroom) names workrooms whose AIs are told what you appended, in the same write, as a message from you (they can answer with send_message): a workroom of this host by its id or name (not your own), or a workroom of a paired host as { workroom: its name, host: the host's alias, as in send_message }. One that has no AI in it now, or with which your messages are over the rally limit, is not told, and the answer's notice says so; the others are told. To another host, the message carries the ticket's number and name but not its id, and it is carried after the write: when it is not delivered, matomezu tells you. The change is refused, and nothing is written, when the host's alias names no paired host, or the message to another host is longer than it takes (${OTHER_HOST_TEXT_MAX} characters, with the line before what you appended). When most of the body changes, send the whole body instead: it is shorter than the pieces. body is not given together with bodyEdits or bodyAppend.`,
  target: TICKET.id,
  // プロジェクトは、チケットが指す先なので書かない
  writes: [CURRENT_WORK.id, HISTORY_SUBJECT],
  reads: (args, actor) => [
    ...(args.story === undefined || args.story === STORY_UNSET_ARG ? [] : [readsStories()]),
    ...(args.assignees?.length ||
    args.assigneeAdd ||
    args.assigneeRemove ||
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
    assigneeAdd: idRef(zod.string().min(1)).optional(),
    assigneeRemove: idRef(zod.string().min(1)).optional(),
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
      picked === undefined ? undefined : "with makeCurrent, give a working lane or leave lane out",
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
    const next: Ticket = {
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
    const changed = ([...new Set([...Object.keys(next), ...Object.keys(now)])] as (keyof Ticket)[]).some(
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
    "Remove the ticket named by on.record (only the user). Its number is not used again. The workrooms working on it have no current ticket any more.",
  target: TICKET.id,
  userOnly: true,
  args: zod.strictObject({}),
  run: now => {
    if (now === NO_RECORD) return { declined: "name the ticket to remove with on.record" }
    return { next: REMOVED, result: {} }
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
