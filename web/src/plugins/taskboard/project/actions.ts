// プロジェクトのアクション。プロジェクトを作る・閉じる・開け直すは AI も行え、プロジェクトを直す（レーン・タグのプロンプトは AI への指示なので）は利用者だけ
import { z as zod } from "zod"
import { type ActionContext, type Declined, isUser, NO_RECORD, parsedRecord, REMOVED } from "../../../plugin-api"
import { proposable } from "../../base"
import { type Records, readRecord } from "../by"
import { kit } from "../kit"
import { projectChanges } from "./changes"
import {
  CARD_SHOWS,
  CARD_SIZES,
  freePrefix,
  INHERIT_CARD_SIZE,
  LANE_NAME_MAX,
  LANE_SHOWS,
  LANES,
  NO_LANE,
  nameWithin,
  PREFIX,
  PROJECT,
  PROJECT_NAME_MAX,
  type Project,
  prefixKey,
  prefixOverlaps,
  STORY_PREFIX,
  STORY_PREFIX_DEFAULT,
  TAG,
  TAG_NAME_MAX,
  TAGS,
} from "./project"
import { sayIn, templateOf } from "./template"

// アクションが読んだプロジェクト（reads が id で答えた物か、宛先のチケットが指す先）
export const projectOf = (ctx: Records, id: string) => readRecord(ctx, PROJECT, id)

// プレフィクス prefix（チケットプレフィクスかストーリープレフィクス）と、チケットプレフィクスかストーリープレフィクスが同じプロジェクトの、索引キーだけを読む
const readsPrefix = (prefix: string) =>
  [
    { subject: PROJECT.id, where: [{ key: "prefix", eq: prefixKey(prefix) }], keysOnly: true },
    { subject: PROJECT.id, where: [{ key: "storyPrefix", eq: prefixKey(prefix) }], keysOnly: true },
  ] as const
// 読んだ索引キーの中の、id が except でないプロジェクトのプレフィクス（キーの無い行は除く）
export const prefixesRead = (ctx: Records, except?: string) =>
  Object.entries(ctx.keys?.[PROJECT.id] ?? {}).flatMap(([id, k]) =>
    id !== except && typeof k.prefix === "string" && typeof k.storyPrefix === "string"
      ? [{ prefix: k.prefix, storyPrefix: k.storyPrefix }]
      : [],
  )
// チケットプレフィクス prefix とストーリープレフィクス story が、自分どうしかほかのプロジェクトと重なるときの断り（重ならなければ undefined）。
// 重なりの決まりは prefixOverlaps。ほかのプロジェクトは、読んだ索引キーの中の、id が except でない物（except は直すプロジェクト自身。キーの無い行は比べない）
function prefixesTaken(ctx: Records, prefix: string, story: string, except?: string): string | undefined {
  const overlaps = prefixOverlaps(prefix, story, prefixesRead(ctx, except))
  if (overlaps.storyIsTicket) return `the story prefix ${story} is the same as the ticket prefix: give another letter`
  if (overlaps.ticketTaken)
    return `a project has the prefix ${prefix} already (as its ticket prefix or story prefix): give another prefix`
  if (overlaps.storyTaken) return `a project has the ticket prefix ${story}: give another story prefix`
  return undefined
}

// 新しいプロジェクト（雛形のレーンとタグを、アクターの言語で入れた物）。プレフィクスが空いているかは、呼ぶ側が確かめる
export const newProject = (
  ctx: Pick<ActionContext, "newId" | "catalog" | "lang">,
  given: Pick<Project, "name" | "prefix" | "storyPrefix" | "trial">,
): Project => ({
  id: ctx.newId(),
  name: given.name,
  prefix: given.prefix,
  closed: false,
  ...templateOf(sayIn(ctx.catalog.messages, ctx.lang), ctx.newId),
  storyPrefix: given.storyPrefix,
  ...(given.trial ? { trial: given.trial } : {}),
})

export const PROJECT_ADD = kit.defineAction({
  id: "project-add",
  title: "add project",
  aiDescription:
    "Add a project (a task board) with the lanes and the ticket tags of the template: to do, in progress and done, the tags task and bug, each with a prompt. name is up to 30 characters. prefix is the head of the ticket numbers: 1 to 3 letters and at most one hyphen at the end, such as T- or ABC (when left out, the first of A-, B-, …, Z-, AA-, … that is free); not the same as another project's ticket prefix or story prefix, whatever the case. storyPrefix (one letter, the head of the story numbers such as S01; S when left out) is not the same as a project's ticket prefix, whatever the case. Returns the project's id, its prefix, and its lanes and tags as {id, name} (point at a lane or tag by its id or name; a lane named like the reserved unsorted is pointed at by its id). trial is only for the user's screen (a project of a model trial, not shown among the projects).",
  target: PROJECT.id,
  // プレフィクスを省けば、空いた物を探すのに全部のプロジェクトの索引キーを読む
  reads: args =>
    args.prefix === undefined
      ? [{ subject: PROJECT.id, where: [], keysOnly: true }]
      : [...readsPrefix(args.prefix), ...readsPrefix(args.storyPrefix ?? STORY_PREFIX_DEFAULT)],
  args: zod.strictObject({
    name: zod.string().trim().min(1).max(PROJECT_NAME_MAX),
    prefix: PREFIX.optional(),
    storyPrefix: STORY_PREFIX.optional(),
    trial: zod.literal(true).optional(),
  }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this adds a new project: leave on out" }
    // 一覧に出ないプロジェクトを、AI には作らせない
    if (args.trial && !isUser(ctx.actor)) return { declined: "trial is only for the user's screen: leave it out" }
    const prefix = args.prefix ?? freePrefix(prefixesRead(ctx))
    if (prefix === "") return { declined: "every prefix of up to 3 letters is used: give one" }
    const storyPrefix = args.storyPrefix ?? STORY_PREFIX_DEFAULT
    const refusal = prefixesTaken(ctx, prefix, storyPrefix)
    if (refusal !== undefined) return { declined: refusal }
    const project = newProject(ctx, { name: args.name, prefix, storyPrefix, trial: args.trial })
    const lanes = project.lanes.flatMap(l => (l.kind === "lane" ? [{ id: l.id, name: l.name }] : []))
    const tags = project.tags.map(t => ({ id: t.id, name: t.name }))
    return { next: project, result: { project: project.id, prefix: project.prefix, lanes, tags } }
  },
})

const LANE_INPUT = zod.union([
  zod.strictObject({
    kind: zod.literal("lane"),
    id: zod.string().min(1).optional(),
    name: nameWithin(LANE_NAME_MAX),
    prompt: zod.string(),
    cardSize: zod.enum([INHERIT_CARD_SIZE, ...CARD_SIZES]),
    working: zod.literal(true).optional(),
  }),
  zod.strictObject({ kind: zod.literal("unsorted"), shown: zod.boolean() }),
])
const TAG_INPUT = TAG.extend({ id: zod.string().min(1).optional(), name: nameWithin(TAG_NAME_MAX) })

const TICKET_ID = kit.name("ticket")

// 完了のレーンか作業中のレーン（role）を決める: 引数 ref が無ければ今のまま（新しいレーンの並びに無ければ none）、あれば none か、新しいレーンの並びの id か名前
function resolveRoleLane(
  role: "done" | "working",
  now: string | undefined,
  ref: string | undefined,
  lanes: Project["lanes"],
): { id: string } | { declined: string } {
  const rows = lanes.flatMap(l => (l.kind === "lane" ? [l] : []))
  if (ref === undefined) return { id: rows.find(l => l.id === now)?.id ?? NO_LANE }
  if (ref === NO_LANE) return { id: NO_LANE }
  const hit =
    rows.find(l => l.id === ref) ??
    (rows.filter(l => l.name === ref).length === 1 ? rows.find(l => l.name === ref) : undefined)
  return hit
    ? { id: hit.id }
    : { declined: `the ${role} lane "${ref}" is not a lane of the project: give a lane's id or name, or none` }
}

const UPDATE_ARGS = zod.strictObject({
  name: zod.string().trim().min(1).max(PROJECT_NAME_MAX).optional(),
  prefix: PREFIX.optional(),
  storyPrefix: STORY_PREFIX.optional(),
  lanes: zod.array(LANE_INPUT).optional(),
  tags: zod.array(TAG_INPUT).optional(),
  doneLane: zod.string().min(1).optional(),
  workingLane: zod.string().min(1).optional(),
  cardSize: zod.enum(CARD_SIZES).optional(),
  cardShows: CARD_SHOWS.partial().optional(),
  laneShows: LANE_SHOWS.partial().optional(),
})
type UpdateArgs = zod.output<typeof UPDATE_ARGS>

// projectUpdated が見る索引キー: プレフィクスの重なりのほか、完了のレーンが変わりうるとき（doneLane か lanes があるとき）は、前と後の完了のレーンにチケットがいないかを確かめるために、プロジェクト on のチケットの索引キー
// （project は ticket を読まない向きなので、id だけを書く）
const readsUpdate = (args: UpdateArgs, on: string | undefined) => [
  ...(args.prefix === undefined ? [] : readsPrefix(args.prefix)),
  ...(args.storyPrefix === undefined ? [] : readsPrefix(args.storyPrefix)),
  ...(on === undefined || (args.doneLane === undefined && args.lanes === undefined)
    ? []
    : [{ subject: TICKET_ID, where: [{ key: "project" as const, eq: on }], keysOnly: true as const }]),
]

// プロジェクト now を引数 args で直した物。read は readsUpdate で読んだ索引キー。新しいレーンとタグの id は newId で振る
function projectUpdated(
  now: Project,
  args: UpdateArgs,
  read: Pick<Records, "keys">,
  newId: () => string,
): { next: Project } | Declined {
  if (args.prefix !== undefined || args.storyPrefix !== undefined) {
    const refusal = prefixesTaken(read, args.prefix ?? now.prefix, args.storyPrefix ?? now.storyPrefix, now.id)
    if (refusal !== undefined) return { declined: refusal }
  }
  const knownLanes = new Set(now.lanes.flatMap(l => (l.kind === "lane" ? [l.id] : [])))
  if (args.lanes?.some(l => l.kind === "lane" && l.id !== undefined && !knownLanes.has(l.id)))
    return { declined: "a lane has an id that is not in the project: leave the id out to make a new lane" }
  const knownTags = new Set(now.tags.map(t => t.id))
  if (args.tags?.some(t => t.id !== undefined && !knownTags.has(t.id)))
    return { declined: "a tag has an id that is not in the project: leave the id out to make a new tag" }
  const lanes = args.lanes?.map(l => (l.kind === "lane" ? { ...l, id: l.id ?? newId() } : l))
  const tags = args.tags?.map(t => ({ ...t, id: t.id ?? newId() }))
  if (lanes && !LANES.safeParse(lanes).success)
    return { declined: "the lanes need exactly one unsorted row, and the lane ids and names must not repeat" }
  if (tags && !TAGS.safeParse(tags).success) return { declined: "the tag ids and names must not repeat" }
  const done = resolveRoleLane("done", now.doneLane, args.doneLane, (lanes ?? now.lanes) as Project["lanes"])
  if ("declined" in done) return done
  const working = resolveRoleLane(
    "working",
    now.workingLane,
    args.workingLane,
    (lanes ?? now.lanes) as Project["lanes"],
  )
  if ("declined" in working) return working
  if (done.id !== NO_LANE && done.id === working.id)
    return {
      declined:
        "one lane cannot be both the done lane and the working lane: make another lane the working lane, or none",
    }
  const { doneLane: _done, workingLane: _working, ...kept } = now
  const next: Project = {
    ...kept,
    ...(args.name === undefined ? {} : { name: args.name }),
    ...(args.prefix === undefined ? {} : { prefix: args.prefix }),
    ...(args.storyPrefix === undefined ? {} : { storyPrefix: args.storyPrefix }),
    ...(lanes === undefined ? {} : { lanes: lanes as Project["lanes"] }),
    ...(tags === undefined ? {} : { tags: tags as Project["tags"] }),
    ...(done.id === NO_LANE ? {} : { doneLane: done.id }),
    ...(working.id === NO_LANE ? {} : { workingLane: working.id }),
    ...(args.cardSize === undefined ? {} : { cardSize: args.cardSize }),
    cardShows: { ...now.cardShows, ...args.cardShows },
    laneShows: { ...now.laneShows, ...args.laneShows },
  }
  const was = now.doneLane ?? NO_LANE
  const after = next.doneLane ?? NO_LANE
  if (after !== was) {
    // 完了のレーンは、前と後のレーンにチケットがいないときだけ変わる（完了のレーンへ入る道を ticket-complete だけにし、完了でなくなるチケットを作らない）
    const lanesOfTickets = new Set(Object.values(read.keys?.[TICKET_ID] ?? {}).map(k => k.lane))
    if ([was, after].some(l => l !== NO_LANE && lanesOfTickets.has(l)))
      return {
        declined:
          "the done lane changes only while neither the old nor the new done lane has tickets: move them to another lane with ticket-update first",
      }
  }
  return { next }
}

// AI が頼むときに、変わる所を答える（changes.ts の projectChanges が、直す前と後の全部のフィールドを比べる）
const PROPOSABLE_PROJECT_UPDATE = proposable(UPDATE_ARGS, {
  reads: (args, on) => (on === NO_RECORD ? [] : [{ subject: PROJECT.id, id: on }, ...readsUpdate(args, on)]),
  changes: (args, on, read) => {
    const now = on === NO_RECORD ? NO_RECORD : parsedRecord(PROJECT, read.record(PROJECT.id, on))
    if (now === NO_RECORD) return { declined: "name the project to change with on.record" }
    if (now.closed) return { declined: "the project is closed: it cannot be changed until it is reopened" }
    let made = 0
    const updated = projectUpdated(now, args, read, () => `new-${++made}`)
    return "declined" in updated ? updated : projectChanges(now, updated.next)
  },
})

export const PROJECT_UPDATE = kit.defineAction({
  id: "project-update",
  title: "update project",
  aiDescription: `Change the name, the prefix, the story prefix (storyPrefix; both as in project-add), the lanes, the ticket tags, the card size (cardSize: large, medium or small; each lane row has cardSize too, inherit or a size), what the cards show (cardShows: priority and volume, each true or false; a field left out stays as it is), what the title bars of the lanes show (laneShows: count, true or false; a field left out stays as it is), the working lane (workingLane: a lane of the new lanes by its id or name, or none; one at most, and never the done lane) or the done lane (doneLane: a lane of the new lanes by its id or name, or none; refused while the old or the new done lane has tickets, also when the done lane's row is left out of lanes, and when that lane is the working lane) of the project named by on.record (only the user, because the prompts of the lanes and the tags tell you how to work; refused while the project is closed). lanes and tags are the whole new lists: a row with an id keeps that lane or tag, a row without an id is new. Changing the working lane, the done lane or the order of the lanes, or removing a lane, changes the workrooms' current work as moving the tickets would (see current-work). A lane or tag left out is removed; the tickets keep it and read as unsorted, or without that tag. The names of lanes and tags are up to ${LANE_NAME_MAX} wide: a full-width character (such as a kanji or a kana) counts 1.6, any other 1.`,
  target: PROJECT.id,
  // （作業中のレーンが変わったときのカレントワークの直しは、プロジェクトの変わりに応じるフォローステップが行う）
  reads: (args, _actor, on) => readsUpdate(args, on),
  userOnly: true,
  args: UPDATE_ARGS,
  proposable: PROPOSABLE_PROJECT_UPDATE,
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the project to change with on.record" }
    const updated = projectUpdated(now, args, ctx, ctx.newId)
    return "declined" in updated ? updated : { next: updated.next, result: {} }
  },
})

export const PROJECT_CLOSE = kit.defineAction({
  id: "project-close",
  title: "close project",
  aiDescription:
    "Close the project named by on.record (when the user asks you to): no ticket can be added to it and the project cannot be changed until it is reopened, but its tickets can still be changed.",
  target: PROJECT.id,
  args: zod.strictObject({}),
  run: now => {
    if (now === NO_RECORD) return { declined: "name the project to close with on.record" }
    if (now.closed) return { declined: "the project is closed already" }
    return { next: { ...now, closed: true }, result: {} }
  },
})

// 閉じたプロジェクトを消す（利用者だけ）。そのチケット・ストーリー・チケットの履歴と、
// チケットとプロジェクトのバックヤードのブックは、消えた先の片付けと core が同じ書き込みで消す
export const PROJECT_REMOVE = kit.defineAction({
  id: "project-remove",
  title: "delete project",
  aiDescription: "Delete the closed project named by on.record with its tickets and stories (only the user).",
  target: PROJECT.id,
  userOnly: true,
  args: zod.strictObject({}),
  run: now => {
    if (now === NO_RECORD) return { declined: "name the project to delete with on.record" }
    if (!now.closed) return { declined: "close the project before deleting it" }
    return { next: REMOVED, result: {} }
  },
})

export const PROJECT_REOPEN = kit.defineAction({
  id: "project-reopen",
  title: "reopen project",
  aiDescription: "Reopen the closed project named by on.record (when the user asks you to).",
  target: PROJECT.id,
  args: zod.strictObject({}),
  run: now => {
    if (now === NO_RECORD) return { declined: "name the project to reopen with on.record" }
    if (!now.closed) return { declined: "the project is not closed" }
    return { next: { ...now, closed: false }, result: {} }
  },
})
