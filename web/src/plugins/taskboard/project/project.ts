// プロジェクト: タスクボード 1 枚の区切り。名前・チケットプレフィクス（チケットの番号の頭）・閉じているか・レーンの並び・チケットタグを持つ。
// レーンの並びには未分類の行もちょうど 1 つ入る（並べ替えた位置が残り、shown が「未分類を表示する」）。
// チケットはレーン・タグを id で指す（消したときにチケットは書き換えず、読む側が「無いレーンは未分類、無いタグは外す」とする）。
// 閉じたプロジェクトには、チケットを足せず、プロジェクトも開け直すほかは直せない（認可ステップ closed-project）

import { z } from "zod"
import { NO_RECORD, PALETTE, parsedRecord } from "../../../plugin-api"
import { kit } from "../kit"
import { NOTE_REQUESTS_READS, projectNoteRequests } from "./note-requests"

export const PROJECT_NAME_MAX = 30
// レーンとチケットタグの名前の上限は、字の数でなく幅で数える（全角の字は 1.6、ほかは 1）。
// レーンの題（幅 240px、件数 4 桁と並べて）とチケットカードのタグに、日本語で 10 字・ドイツ語で 16 字ほどが切らずに入る
export const LANE_NAME_MAX = 16
export const TAG_NAME_MAX = 16
const WIDE_WEIGHT = 1.6
// 全角の字（漢字・かな・ハングル・全角の記号など。East Asian Width の W と F のおよそ）
const WIDE =
  /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|[\u{20000}-\u{3fffd}]/u

// 名前の幅（全角の字は 1.6、ほかの字は 1。結合する字も 1 と数える）
export function nameWidth(name: string): number {
  let width = 0
  for (const ch of name) width += WIDE.test(ch) ? WIDE_WEIGHT : 1
  return Math.round(width * 10) / 10
}

// 幅が max を超えない所まで、名前の後ろを削る（打っている名前を上限で止める）
export function clipName(name: string, max: number): string {
  let out = ""
  for (const ch of name) {
    if (nameWidth(out + ch) > max) break
    out += ch
  }
  return out
}

// 幅の上限のある名前（前後の空白は除いて数える）
export const nameWithin = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .refine(
      name => nameWidth(name) <= max,
      `up to ${max} wide (a full-width character such as a kanji counts as ${WIDE_WEIGHT})`,
    )

// チケットプレフィクス: 英字 1〜3 字と、最後にハイフン 1 つまで（ハイフンまで含めて持つ。例 T-）
export const PREFIX_PATTERN = /^[A-Za-z]{1,3}-?$/
const PREFIX = z.string().trim().regex(PREFIX_PATTERN)

// ストーリープレフィクス: ストーリーの番号の頭の英字 1 字（2 桁の番号と合わせて S01 の 3 字）。
// どのプロジェクトのチケットプレフィクスとも重ならない（大文字小文字を分けない。文中のチケットの番号と取り違えないため）
export const STORY_PREFIX_PATTERN = /^[A-Za-z]$/
const STORY_PREFIX = z.string().trim().regex(STORY_PREFIX_PATTERN)
export const STORY_PREFIX_DEFAULT = "S"

// 名前 a と b が同じか（前後の空白を除いて比べる。caseless なら大文字小文字を分けない）
export const sameName = (a: string, b: string, caseless = false) =>
  caseless ? a.trim().toLowerCase() === b.trim().toLowerCase() : a.trim() === b.trim()

// チケットプレフィクスを比べる形（大文字と小文字を分けない）
export const prefixKey = (prefix: string) => prefix.trim().toLowerCase()

// チケットプレフィクス prefix とストーリープレフィクス story の、自分どうしかほかのプロジェクト others との重なり。
// チケットプレフィクスは、ほかのプロジェクトのチケットプレフィクスともストーリープレフィクスとも重ならない。ストーリープレフィクスは、チケットプレフィクスとだけ重ならない
// （ストーリーの番号は文中で探さないので、ストーリープレフィクスどうしは重なってよい）
export interface PrefixOverlaps {
  storyIsTicket: boolean // ストーリープレフィクスが、自分のチケットプレフィクスと同じ
  ticketTaken: boolean // チケットプレフィクスが、ほかのプロジェクトのどちらかのプレフィクスと同じ
  storyTaken: boolean // ストーリープレフィクスが、ほかのプロジェクトのチケットプレフィクスと同じ
}
export const prefixOverlaps = (
  prefix: string,
  story: string,
  others: readonly { prefix: string; storyPrefix: string }[],
): PrefixOverlaps => ({
  storyIsTicket: prefixKey(prefix) === prefixKey(story),
  ticketTaken: others.some(
    o => prefixKey(o.prefix) === prefixKey(prefix) || prefixKey(o.storyPrefix) === prefixKey(prefix),
  ),
  storyTaken: others.some(o => prefixKey(o.prefix) === prefixKey(story)),
})

// 新しいプロジェクトのチケットプレフィクスの初めの値: A-・B-…・Z-、AA-・AB-…・ZZZ- の順で、ほかのプロジェクト others と重ならない（prefixOverlaps の ticketTaken でない）最初の物。
// 全部が重なれば空（打ってもらう）
export function freePrefix(others: readonly { prefix: string; storyPrefix: string }[]): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
  let heads = [""]
  for (let length = 1; length <= 3; length++) {
    heads = heads.flatMap(h => [...letters].map(l => h + l))
    const free = heads.find(h => !prefixOverlaps(`${h}-`, "", others).ticketTaken)
    if (free !== undefined) return `${free}-`
  }
  return ""
}

// プロジェクト p の、自分どうしかほかのプロジェクト others と重なるプレフィクスのフィールドの名前（prefixOverlaps の決まり。重ならなければ空）
function prefixConflicts(
  p: { prefix: string; storyPrefix: string },
  others: readonly { prefix: string; storyPrefix: string }[],
): ("prefix" | "storyPrefix")[] {
  const o = prefixOverlaps(p.prefix, p.storyPrefix, others)
  return [
    ...(o.ticketTaken ? ["prefix" as const] : []),
    ...(o.storyIsTicket || o.storyTaken ? ["storyPrefix" as const] : []),
  ]
}

// 名前の並び names のうち、ほかと重なっている物の位置（空の名前は数えない）
export function repeatedAt(names: readonly string[]): ReadonlySet<number> {
  const at = new Set<number>()
  names.forEach((n, i) => {
    if (n.trim() !== "" && names.some((m, k) => k !== i && sameName(m, n))) at.add(i)
  })
  return at
}

export const UNSORTED = "unsorted" // 未分類の行・チケットのレーンの値
// チケットカードの大きさ（チケットサイズ）: large は題を折り返し、medium は題を 1 行で切り、small は番号と題の 1 行だけ。
// レーンは inherit でプロジェクトの大きさに従う。完了のレーンにしたレーンは、画面で small にする（DONE_LANE_CARD_SIZE）
export const CARD_SIZES = ["large", "medium", "small"] as const
export type CardSize = (typeof CARD_SIZES)[number]
export const INHERIT_CARD_SIZE = "inherit"
export const DONE_LANE_CARD_SIZE: CardSize = "small"
// レーン lane が、プロジェクト project の完了のレーンか（完了のレーンが無ければ、どのレーンも違う）
export const inDoneLane = (project: { doneLane?: string | undefined }, lane: string): boolean =>
  project.doneLane !== undefined && project.doneLane === lane
// レーン lane にあるチケットが担当を持てるか（完了のレーンでは持てない）
export const takesAssignees = (project: { doneLane?: string | undefined }, lane: string): boolean =>
  !inDoneLane(project, lane)
// レーン lane が、プロジェクト project の作業中のレーンか
export const inWorkingLane = (project: { workingLane?: string | undefined }, lane: string): boolean =>
  project.workingLane !== undefined && project.workingLane === lane
// レーン lane が、始めた作業の続いているレーンか: 作業中のレーンか、並びでそこから右へ完了のレーンの手前まで
// （完了のレーンが作業中のレーンより左か無ければ、右の全部）。未分類・無いレーンは違い、作業中のレーンが無ければどのレーンも違う
export function inOngoingLane(
  project: {
    doneLane?: string | undefined
    workingLane?: string | undefined
    lanes: readonly ({ kind: "lane"; id: string } | { kind: "unsorted" })[]
  },
  lane: string,
): boolean {
  const ids = project.lanes.flatMap(l => (l.kind === "lane" ? [l.id] : []))
  const from = ids.findIndex(id => inWorkingLane(project, id))
  if (from < 0) return false
  const right = ids.slice(from)
  const done = right.findIndex(id => inDoneLane(project, id))
  return (done < 0 ? right : right.slice(0, done)).includes(lane)
}

// レーン lane のチケットを、ワークルームのカレントチケットにするときのレーン: 作業中のレーンならそのまま、ほかは作業中のレーン。
// 完了のレーンにある・作業中のレーンが無いときは断る（ticket-start と、担当に入れて今の作業にする指定が使う）
export function laneToWorkOn(
  project: { doneLane?: string | undefined; workingLane?: string | undefined },
  lane: string,
): string | { declined: string } {
  if (inDoneLane(project, lane)) return { declined: "the ticket is completed" }
  return (
    project.workingLane ?? {
      declined: "the project has no working lane: the user chooses one in the project settings",
    }
  )
}

// チケットカードに出す物の、出す・出さない（priority は右下の優先度の印）。プロジェクトごと
export const CARD_SHOWS = z.strictObject({ priority: z.boolean(), volume: z.boolean() })
export type CardShows = z.output<typeof CARD_SHOWS>
export const CARD_SHOWS_DEFAULT: CardShows = { priority: true, volume: true }

// レーンのタイトル帯に出す物の、出す・出さない（count は名前の右のチケットの数）。プロジェクトごと
export const LANE_SHOWS = z.strictObject({ count: z.boolean() })
export type LaneShows = z.output<typeof LANE_SHOWS>
export const LANE_SHOWS_DEFAULT: LaneShows = { count: true }

export const NO_LANE = "none" // 完了のレーン・作業中のレーンを無しにするときの、project-update の doneLane・workingLane の値（プロジェクトのレコードではその項目を持たない）

const LANE = z.strictObject({
  kind: z.literal("lane"),
  id: z.string().min(1),
  name: nameWithin(LANE_NAME_MAX),
  prompt: z.string(), // AI がそのレーンでチケットをどう扱うかの指示
  cardSize: z.enum([INHERIT_CARD_SIZE, ...CARD_SIZES]), // このレーンのチケットカードの大きさ（inherit はプロジェクトの大きさ）
})
const UNSORTED_ROW = z.strictObject({ kind: z.literal("unsorted"), shown: z.boolean() })
const TAG = z.strictObject({
  id: z.string().min(1),
  name: nameWithin(TAG_NAME_MAX),
  color: z.enum(PALETTE), // 色の役割（なしは無い）
  enabled: z.boolean(), // 外すと、新しくは付けられない（もう付いている物はそのまま）
  prompt: z.string(), // AI がそのタグのチケットをどう扱うかの指示
})

// レーンの並びの形: 未分類がちょうど 1 つ、レーンの id と名前は重ならない
const lanesOk = (lanes: readonly z.output<typeof LANE | typeof UNSORTED_ROW>[]) => {
  const rows = lanes.filter((l): l is z.output<typeof LANE> => l.kind === "lane")
  return (
    lanes.filter(l => l.kind === "unsorted").length === 1 &&
    new Set(rows.map(l => l.id)).size === rows.length &&
    repeatedAt(rows.map(l => l.name)).size === 0
  )
}
const tagsOk = (tags: readonly z.output<typeof TAG>[]) =>
  new Set(tags.map(t => t.id)).size === tags.length && repeatedAt(tags.map(t => t.name)).size === 0

export const LANES = z.array(z.union([LANE, UNSORTED_ROW])).refine(lanesOk)
export const TAGS = z.array(TAG).refine(tagsOk)
export { LANE, PREFIX, STORY_PREFIX, TAG, UNSORTED_ROW }

// プロジェクトのレコードの形（定義より先に使う物が読む）
const PROJECT_RECORD = z
  .strictObject({
    id: z.string().min(1),
    name: z.string().trim().min(1).max(PROJECT_NAME_MAX),
    prefix: PREFIX,
    closed: z.boolean(),
    lanes: LANES,
    tags: TAGS,
    doneLane: z.string().min(1).optional(), // 完了のレーンの id（無ければ完了のレーンは無い。レーンを消したら外す）
    // 作業中のレーンの id（このレーンにあるチケットだけが、担当のワークルームのカレントチケットになれる。なった物は inOngoingLane のレーンにある間そのまま。無ければ作業中のレーンは無い。レーンを消したら外す）
    workingLane: z.string().min(1).optional(),
    cardSize: z.enum(CARD_SIZES), // チケットカードの大きさ（レーンが inherit のとき）
    cardShows: CARD_SHOWS, // チケットカードに出す物
    laneShows: LANE_SHOWS, // レーンのタイトル帯に出す物
    storyPrefix: STORY_PREFIX, // ストーリープレフィクス（ストーリーの番号の頭）
    // 試験用プロジェクトの印（モデル試験が、試験の間だけ作る。無ければ、ふつうのプロジェクト）。プロジェクトの一覧・タスクボード・最初の案内には出さず、
    // チケットの作業は、管理者への知らせと引継ぎの対象にしない
    trial: z.literal(true).optional(),
  })
  .refine(p => p.doneLane === undefined || !inWorkingLane(p, p.doneLane)) // 1 つのレーンが完了と作業中を兼ねない

// 版 1 のプロジェクトを版 2 にする: レーンごとの作業中の印（working）をやめ、印のあるレーンのうち並びで最初の物を workingLane にする（形の違う物はそのまま）
function oneWorkingLane(record: unknown): unknown {
  if (typeof record !== "object" || record === null || !("lanes" in record) || !Array.isArray(record.lanes))
    return record
  const lanes = record.lanes as readonly unknown[]
  const marked = (l: unknown): l is { id: unknown; working: true } =>
    typeof l === "object" && l !== null && "id" in l && "working" in l && l.working === true
  const first = lanes.find(marked)
  return {
    ...record,
    lanes: lanes.map(l => {
      if (!marked(l)) return l
      const { working: _mark, ...lane } = l
      return lane
    }),
    ...(first === undefined ? {} : { workingLane: first.id }),
  }
}

// レコード record が試験用プロジェクトか（形に合わない物は、ふつうのプロジェクトとして数える）
export const isTrialProject = (record: unknown): boolean => PROJECT_RECORD.safeParse(record).data?.trial === true

export const PROJECT = kit.defineSubject({
  id: "project",
  shownToVisitors: true,
  title: "project",
  aiDescription: `A project: one task board. It has a name, the prefix of its ticket numbers (such as T-), closed (no ticket can be added to a closed project, and the project cannot be changed but reopened), the lanes in order (each with a prompt that tells you how to handle the tickets in the lane; unsorted is a row of the lanes too), workingLane (the id of the working lane, one at most; absent when there is none; only a ticket in it can become the current ticket of its assignees' workrooms, and it stays current in the lanes after it, before the done lane, too (see current-work)), doneLane (the id of the lane where completed tickets are; absent when there is none; never the working lane; a ticket gets there only through ${kit.name("ticket-complete")}: the prompt of the done lane tells when a ticket is done, and then you complete it with ${kit.name("ticket-complete")}), the ticket tags (each with a prompt that tells you how to handle the tickets with the tag) and cardSize (large, medium or small: how big the ticket cards are drawn on the board; each lane has a cardSize too, where inherit takes the project's) and cardShows (what the ticket cards show besides the number and the name: priority, whether the card shows the ticket's priority, and volume, whether it shows the ticket's volume) and laneShows (what the title bars of the lanes show besides the name: count, whether the title bar shows how many ticket cards the lane shows) and storyPrefix (one letter: the head of the numbers of the project's stories, such as S for S01; never the same as a project's ticket prefix, whatever the case). trial marks the project of a trial of a model or a workflow: it is there only during the trial and is not shown among the user's projects. A closed project is left out of the list by default: the list says how many it left out.`,
  record: PROJECT_RECORD,
  version: 2, // 作業中のレーンを、レーンごとの印から workingLane の 1 つにした
  migrate: { 1: oneWorkingLane },
  // prefix は、重なりを確かめるのに比べる形（前後の空白を除き、小文字にした物）
  // storyPrefix は、ストーリープレフィクスを同じ形にした物（チケットプレフィクスと重ならないかを確かめる）
  keys: {
    prefix: { type: "text", of: p => prefixKey(p.prefix) },
    storyPrefix: { type: "text", of: p => prefixKey(p.storyPrefix) },
    closed: { type: "number", of: p => (p.closed ? 1 : undefined) }, // 閉じていれば 1（開いていれば値なし）
  },
  // 伝言などは、プロジェクトのレーンと、プロジェクトそれ自身（タスクボードの頭の行のチケット追加のボタン）に付く（消したレーンの物は外れる）
  // プロジェクトアーカイブの元になる。インポートでぶつかるのはプレフィクスで、ダイアログで直せる
  archive: { conflicts: prefixConflicts, edits: ["prefix", "storyPrefix"] },
  annotations: { anchors: p => [p.id, ...p.lanes.flatMap(l => (l.kind === "lane" ? [l.id] : []))] },
  // プロジェクトへの伝言には、チケットを足す依頼アクションを添えられる（project/note-requests.ts）
  noteRequests: (record, read) => {
    const project = parsedRecord({ record: PROJECT_RECORD }, record)
    return project === NO_RECORD ? [] : projectNoteRequests(project, read)
  },
  noteRequestsReads: NOTE_REQUESTS_READS,
  aiBrief: p => `${p.prefix} ${p.name}`,
  // 一覧はチケットプレフィクスの順に 100 件ずつ（閉じた物も溜まる。続きは before で取る）
  aiList: { order: { key: "prefix", dir: "asc" }, limit: 100 },
  aiListed: { unlistedKey: "closed", unlisted: "closed projects" },
  // チケットプレフィクスが変わったら、このプロジェクトのチケットの番号の見せ方が変わる（チケットのプロジェクトと番号は変わらないので、番号の見せ方が変わるのはここだけ。
  // チケットの種類はこのファイルを読むので、id を名前で書く）
  workRecordsRenamedBy: (before, after) => {
    const [was, now] = [
      parsedRecord({ record: PROJECT_RECORD }, before),
      parsedRecord({ record: PROJECT_RECORD }, after),
    ]
    if (was === NO_RECORD || now === NO_RECORD || was.prefix === now.prefix) return []
    return [{ subject: kit.name("ticket"), where: [{ key: "project", eq: now.id }] }]
  },
  // 参加した AI に、プロジェクトが 1 つも無い（閉じた物は数え、試験用プロジェクトは数えない）ことを添える（利用者は参加を受け入れたときのダイアログやプロジェクトの一覧で作る）
  aiJoinedWorkroomReads: [kit.name("project")],
  aiJoinedWorkroom: (_workroom, read) =>
    read.find(kit.name("project"), []).every(isTrialProject)
      ? "There is no project (task board) yet: the user makes one on the screen. When the user asks you to, make one with @matomezu/taskboard:project-add."
      : undefined,
})

// プロジェクトのレコードの形
export type Project = z.output<typeof PROJECT.record>
