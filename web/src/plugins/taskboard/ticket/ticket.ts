// チケット: タスクボードの 1 枚。1 枚が 1 件のレコードで、プロジェクトの id（project）を持つ。
// 番号（number）はプロジェクトごとの連番で、使い回さない（番号の表の区切りがプロジェクトの id）。
// レーン（lane。レーンの id か未分類）・タグ（tags。タグの id の並び。空ならタグなし）は id を書いたまま残し、読む側が「無い物は未分類・付いていない」とする。
// タグは付けた順のまま持ち、見せるときはプロジェクトのタグの順に並べる（tagsOf）。
// ストーリー（story。同じプロジェクトのストーリーの id）は 0 か 1 つで、ストーリーを消すと同じ書き込みで外れる（消えた先の片付け。boundRecords）

import { z } from "zod"
import { NO_RECORD, parsedRecord, REMOVED } from "../../../plugin-api"
import { BY, migrateByIn, WORKROOM_SUBJECT } from "../by"
import { kit } from "../kit"
import { isTrialProject, PROJECT, UNSORTED } from "../project"
import { STORY, storyLabelIn } from "../story"
import { leadOf } from "./current"
import { storyTicketLabel, ticketLabel } from "./label"
import { ticketQuickActions } from "./quick-actions"

export const TICKET_NAME_MAX = 50
export const PRIORITIES = ["lowest", "low", "medium", "high", "highest"] as const
export const PRIORITY_DEFAULT = "medium"
// チケットボリューム（規模）: 見積もった作業の重さの 5 段と、まだ見積もっていない none。重みの点数は持たない（数える側が段から決める）
export const VOLUMES = ["none", "xs", "s", "m", "l", "xl"] as const
export const VOLUME_DEFAULT = "none"
const RELEASE_NOTE_MAX = 100
// リリースノートの状態: ticket-complete で完了したチケットだけが持つ。未記入（pending）か、書いた 1 行（written）か、記入不要（skipped: リリースノートに出さないと決めた）。
// 完了のレーンから出すと外れる。release-note-write はこの形をそのまま受ける
// チケット ticket のリリースノートの行の id（行のアンカー。チケットそれ自身の id と分ける）
export const releaseNoteLineIdOf = (ticket: string) => `${ticket}:release-note`

export const RELEASE_NOTE = z.union([
  z.strictObject({ state: z.literal("pending") }),
  z.strictObject({ state: z.literal("skipped") }),
  z.strictObject({ state: z.literal("written"), text: z.string().trim().min(1).max(RELEASE_NOTE_MAX) }),
])

const TICKET_RECORD = z.strictObject({
  id: z.string().min(1),
  project: z.string().min(1),
  number: z.number().int().min(1),
  name: z.string().trim().min(1).max(TICKET_NAME_MAX),
  body: z.string(),
  lane: z.string().min(1),
  priority: z.enum(PRIORITIES),
  volume: z.enum(VOLUMES),
  assignees: z.array(z.string().min(1)), // 担当のワークルームの id（順序つき。ワークルームを消すと同じ書き込みで外れる）
  createdAt: z.string(),
  createdBy: BY, // 起票した者（起票は履歴の行にせず、ここと createdAt から見せる）
  updatedAt: z.string(),
  locked: z.literal(true).optional(), // ロックの印（base の lockable）
  tags: z.array(z.string().min(1)).refine(ids => new Set(ids).size === ids.length), // 付けたタグの id（付けた順。重ならない。消したタグの id は書いたまま残し、読む側が外す）
  story: z.string().min(1).optional(), // ストーリーの id（無ければストーリー無し）
  releaseNote: RELEASE_NOTE.optional(), // リリースノートの状態（無ければリリースノートに載せない）
  completedAt: z.string().optional(), // 閉じた時点（完了のレーンにあるチケットだけが持つ。ticket-complete が付け、完了のレーンから出すと外す）
})

// 完了のチケットの本文は、開いたときだけ要る（完了はたまる一方なので）
const HELD_LATER = { fields: ["body"], onlyWith: "completedAt" } as const

// 定義の中で、レコードを読むときの種類（TICKET から引くと、定義が自分を指す）
const TICKET_KIND = { record: TICKET_RECORD, heldLater: HELD_LATER }

// チケットのレコードの形（書くときは、この形の全部が要る）
export type WholeTicket = z.output<typeof TICKET_RECORD>
// 後読みフィールド（本文）を除いた形
export type Ticket = Omit<WholeTicket, (typeof HELD_LATER.fields)[number]>

// 値をチケットとして読む（チケットでなければ undefined）
function ticketIn(value: unknown): Ticket | undefined {
  const ticket = parsedRecord(TICKET_KIND, value)
  return ticket === NO_RECORD ? undefined : ticket
}

export const TICKET = kit.defineSubject({
  id: "ticket",
  shownToVisitors: true,
  title: "ticket",
  aiDescription: `A ticket: one card of a project's task board. It has the project's id, a number (counted for each project and never reused), a name, a body (markdown), the lane (a lane's id of the project, or unsorted), the tags (tags' ids of the project, none or more, no tag twice), the priority (lowest, low, medium, high or highest), the volume (how much work it is: xs, s, m, l or xl, or none while it is not estimated) and the times it was filed and last changed. The assignees are workrooms' ids, in order: the first is the lead (the index key lead), and a ticket in the working lane of its project (its workingLane) can become the current ticket of its assignees' workrooms (see current-work). A lane that is not there any more reads as unsorted; a tag that is not there any more is left out (an assignee or a story is taken off the ticket when its workroom or story is removed). story is the id of the story of the project the ticket belongs to (left out: no story); its label is shown before the ticket's as S01#M-0001. It also has who filed it and when. A locked ticket cannot be changed or removed. A completed ticket (one in the done lane of its project) has completedAt, the time it was completed (ticket-complete sets it; taking the ticket out of the done lane removes it). Completed tickets are left out of the list by default (the list says how many it left out). A ticket's line in the list ends with the names of its lane (unsorted for no lane; the id for a lane named unsorted) and its tags. releaseNote is the ticket's line of the release notes of its project: ${kit.name("ticket-complete")} makes it pending (not written yet), ${kit.name("release-note-write")} writes it (written, with its text) or marks it skipped (not shown in the release notes), and taking the ticket out of the done lane removes it; list the pending ones with where releaseNote pending (the index key releaseNote is pending, written or skipped).`,
  record: TICKET_RECORD,
  heldLater: HELD_LATER,
  // 版 2: 起票した者の鳥と配色を、頭の無い名前から base の列挙の値の id にした
  version: 2,
  migrate: { 1: migrateByIn("createdBy") },
  // 伝言などは、チケットそれ自身と、リリースノートの行（文を書いた間だけ在る）に付く
  annotations: { anchors: t => [t.id, ...(t.releaseNote?.state === "written" ? [releaseNoteLineIdOf(t.id)] : [])] },
  // 属するプロジェクト（プロジェクトの用語集を引く）
  "@matomezu/project-glossary:project-of": record => ticketIn(record)?.project,
  // 先頭は属するプロジェクト（横断検索の当たりが開く先）。ストーリーはその次
  refers: t => [{ subject: PROJECT.id, id: t.project }, ...(t.story ? [{ subject: STORY.id, id: t.story }] : [])],
  // プロジェクトのチケットを、レーンと担当の有無で探す（完了のレーンの確かめなど。担当の人数 assigned は、いない 0）。
  // lead は主担当のワークルームの id（担当がいなければ値なし）。ワークルームが当てられているチケットは assigned で担当のいるチケットを引いて絞る
  keys: {
    project: { type: "text", of: t => t.project },
    lane: { type: "text", of: t => t.lane },
    assigned: { type: "number", of: t => t.assignees.length },
    lead: { type: "text", of: t => leadOf(t) },
    number: { type: "number", of: t => t.number }, // 番号（プロジェクトごとの連番。プロジェクトと合わせて 1 枚を引く）
    story: { type: "text", of: t => t.story }, // ストーリーの id（ストーリー無しなら値なし）
    releaseNote: { type: "text", of: t => t.releaseNote?.state }, // リリースノートの状態（pending・written・skipped。完了していないチケットは値なし）
    completedAt: { type: "text", of: t => t.completedAt }, // 閉じた時点（完了していないチケットは値なし）
  },
  // 担当のワークルームとストーリーが消えたら、同じ書き込みで外す（消えた先の片付け。ロック中のチケットも）。プロジェクトが消えたら、チケットも消す
  boundRecords: [
    {
      subject: PROJECT.id,
      reads: gone => ({ where: [{ key: "project", eq: gone }] }),
      without: () => REMOVED,
    },
    {
      subject: WORKROOM_SUBJECT,
      reads: () => ({ where: [{ key: "assigned", gt: 0 }] }),
      without: (t, gone) => ({ ...t, assignees: t.assignees.filter(w => w !== gone) }),
    },
    {
      subject: STORY.id,
      reads: gone => ({ where: [{ key: "story", eq: gone }] }),
      without: (t, gone) => {
        if (t.story !== gone) return t
        const { story: _, ...rest } = t
        return rest
      },
    },
  ],
  numbered: true,
  lockable: true,
  // 番号と名前が題（チケットプレフィクスは別のレコードなので入れない）、本文が本文
  searchTexts: t => ({ title: `${t.number} ${t.name}`, body: t.body }),
  // 一覧は番号の順に 100 件ずつ（続きは before で取る）
  aiList: { order: { key: "number", dir: "asc" }, limit: 100 },
  // 完了のチケット（閉じた時点を持つチケット）は、既定の目次に載せない（完了はたまる一方なので）。read_records の unlisted で、閉じた新しい順に取れる
  aiListed: {
    unlistedKey: "completedAt",
    unlisted:
      "completed tickets (in the done lane of their project: list them with unlisted only, each line with its completedAt; or with include)",
    list: { order: { key: "completedAt", dir: "desc" }, limit: 20 },
  },
  // 完了のチケットの行には、閉じた時点を添える（どこまで新しい物かを見分けるのに）
  aiRow: t => (t.completedAt === undefined ? {} : { completedAt: t.completedAt }),
  // 作業が閉じているか（閉じた時点を持つ。ticket-complete で完了のレーンに入ると作業が終わる）と、
  // クローズリクエストの［閉じて OK］で行う、作業を閉じるアクション（completion/index.ts の TICKET_COMPLETE。そちらがこの種類を読むので名前で名指す）
  closeWorkAction: kit.name("ticket-complete"),
  workClosed: record => ticketIn(record)?.completedAt !== undefined,
  // 完了のレーンの無いプロジェクトのチケットは、閉じてよいかを尋ねる時に断る（OK のあとに ticket-complete が断って止まらないように）
  aiCloseRequestRules: {
    reads: [kit.name("ticket"), PROJECT.id],
    rulesFor: (_workroom, work, read) => {
      const ticket = ticketIn(read.record(work.subject, work.id))
      const project = ticket ? parsedRecord(PROJECT, read.record(PROJECT.id, ticket.project)) : NO_RECORD
      const refusal =
        project !== NO_RECORD && project.doneLane === undefined
          ? "the project has no done lane, so the ticket cannot be completed: the user chooses it in the project settings"
          : undefined
      return { afterOk: "close", asksChecks: false, ...(refusal ? { refusal } : {}) }
    },
  },
  // 番号は、プロジェクトのプレフィクスを付けた見せ方（プロジェクトが読めなければプレフィクス無しの 4 桁）。ストーリーがあれば、その番号を頭に付ける
  // 括弧の中はレーンとタグの名前（AI が id を読み比べずに済むように）
  aiBrief: (t, ctx) =>
    `${storyTicketLabel(storyLabelOf(t, ctx.record), labelOf(t, ctx.record))} ${t.name} [${placeOf(t, ctx.record).join(", ")}]`,
  // 伝言のスタンドのワンタッチ操作
  quickActionsReads: [PROJECT.id],
  quickActions: (record, read) => {
    return ticketQuickActions(parsedRecord(TICKET_KIND, record), read)
  },
  aiWorkLine: work =>
    work.subject !== kit.name("ticket")
      ? undefined
      : `Before working or asking on another assigned ticket, use ${kit.name("ticket-switch")} and follow its waiting instructions. Respect the user's and administrator's order. While waiting for integration without an order, proceed only if exactly one other assigned ticket is in a working lane. Ask the user if several.`,
  // 作業のレコードの名前: 短く呼ぶ名前は番号、名前はチケットの名前
  workRecordNameReads: [PROJECT.id],
  workRecordName: (record, read) => {
    const t = parsedRecord(TICKET_KIND, record)
    return t === NO_RECORD ? { label: "", name: "" } : { label: labelOf(t, read.record), name: t.name }
  },
  // 試験用プロジェクトのチケットは、管理者への知らせと引継ぎの対象にしない
  workUnannouncedReads: [PROJECT.id],
  workUnannounced: (record, read) => {
    const t = parsedRecord(TICKET_KIND, record)
    return t !== NO_RECORD && isTrialProject(read.record(PROJECT.id, t.project))
  },
})

// チケット t のレーンとタグの、AI に見せる名前（レーンが先。無いレーンと未分類は unsorted、名前が unsorted のレーンは id。無いタグは外し、プロジェクトのタグの順）。
// プロジェクトが読めなければ id のまま
function placeOf(t: Ticket, record: (subject: string, id: string) => unknown): string[] {
  const project = parsedRecord(PROJECT, record(PROJECT.id, t.project))
  if (project === NO_RECORD) return [t.lane, ...t.tags]
  const lane = project.lanes.find(l => l.kind === "lane" && l.id === t.lane)
  const laneName = lane?.kind !== "lane" ? UNSORTED : lane.name === UNSORTED ? lane.id : lane.name
  return [laneName, ...project.tags.filter(g => t.tags.includes(g.id)).map(g => g.name)]
}

// チケット t の番号の見せ方（プロジェクトのプレフィクスを付ける。record でプロジェクトが読めなければプレフィクス無し）
function labelOf(t: { project: string; number: number }, record: (subject: string, id: string) => unknown): string {
  const project = parsedRecord(PROJECT, record(PROJECT.id, t.project))
  return ticketLabel(project === NO_RECORD ? "" : (project.prefix ?? ""), t.number)
}

// チケット t のストーリーの番号の見せ方（ストーリー無しか、ストーリーが読めなければ undefined。プロジェクトが読めなければプレフィクス無し）
function storyLabelOf(
  t: { project: string; story?: string | undefined },
  record: (subject: string, id: string) => unknown,
): string | undefined {
  if (t.story === undefined) return undefined
  const story = parsedRecord(STORY, record(STORY.id, t.story))
  if (story === NO_RECORD || story.project !== t.project) return undefined
  return storyLabelIn(story, record)
}
