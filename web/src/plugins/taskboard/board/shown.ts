// タスクボードの見せ方の決め事（見た目でない。レコードから、画面に出す物を決める）: 一覧の並びと出すタスクボード・タスクボードのレーン・レーンのチケット・タグ。
// 消した物を指しているチケットは書き換えず、ここで読み替える（無いレーンは未分類、無いタグは外す）。閉じたプロジェクトは出さない
import { NO_STATE, type RecordOf } from "../../../plugin-api"
import type { WORKROOM_SUBJECT } from "../by"
import { type CardSize, INHERIT_CARD_SIZE, type Project, UNSORTED } from "../project"
import type { Story } from "../story"
import { type ShownBoard, shownBoardOf, storiesOf, ticketsOfBoard } from "../story/shown"
import { PRIORITIES, PRIORITY_DEFAULT, type Ticket, VOLUMES } from "../ticket"
import { isFiltering, type TicketFilter } from "../wide-search/filter"
import type { Maximized } from "./maximize"

export { PRIORITIES, PRIORITY_DEFAULT, VOLUMES }
export type WorkroomRecord = RecordOf<typeof WORKROOM_SUBJECT>
export type TagRecord = Project["tags"][number]

// 一覧の並び: 利用者の並び order にあるプロジェクトをその順に、並びに無い物（新しい物）は後ろに名前の順。閉じた物と試験用プロジェクトは出さない
export function orderedProjects(projects: readonly Project[], order: readonly string[]): Project[] {
  const open = projects.filter(p => !p.closed && !p.trial)
  const listed = order.flatMap(id => open.filter(p => p.id === id))
  const rest = open.filter(p => !order.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name))
  return [...listed, ...rest]
}

// プロジェクトの並び projects（orderedProjects・shownProjects の答え）にあるプロジェクトのチケットだけ
export function ticketsOfProjects(
  tickets: readonly Ticket[],
  projects: readonly Pick<Project, "id">[],
): readonly Ticket[] {
  const ids = new Set(projects.map(p => p.id))
  return tickets.filter(t => ids.has(t.project))
}

// 絞りのプロジェクトの選びから、閉じたプロジェクトを外した絞り（選んだあとで閉じられた物は、選んでいない物として読む）。外す物が無ければ filter のまま
export function withoutClosedChoices(filter: TicketFilter, projects: readonly Project[]): TicketFilter {
  const closed = filter.projects.filter(id => projects.some(p => p.id === id && p.closed))
  return closed.length === 0 ? filter : { ...filter, projects: filter.projects.filter(id => !closed.includes(id)) }
}

// 出しているタスクボード: 利用者の設定の値 shown（無ければ、まだ選んでいないので並びの最初の 1 枚。空の並びは何も出さない）の中の、並び ordered にある物を、並びの順に
export function shownProjects(ordered: readonly Project[], shown: readonly string[] | undefined): Project[] {
  if (shown === undefined) return ordered.slice(0, 1)
  return ordered.filter(p => shown.includes(p.id))
}

// タスクボードに出すレーン（設定の並びのとおり。未分類は「未分類を表示する」がオンのときと、絞りに合うチケットが未分類にあるとき）
export interface LaneInfo {
  id: string // レーンの id（未分類は UNSORTED）
  name: string | null // レーンの名前（未分類は null で、画面が文言を出す）
}

// matched は絞りに合うチケットをレーンごとに分けた物（ticketsByLane。絞っていないときは渡さない）。
// 「未分類を表示する」はプロジェクトのデータなので書き換えず、絞りの間だけ未分類を出す
export function lanesOf(project: Project, matched?: Readonly<Record<string, readonly Ticket[]>>): LaneInfo[] {
  const unsorted = (matched?.[UNSORTED]?.length ?? 0) > 0
  return project.lanes.flatMap((l): LaneInfo[] =>
    l.kind === "lane" ? [{ id: l.id, name: l.name }] : l.shown || unsorted ? [{ id: UNSORTED, name: null }] : [],
  )
}

// プロジェクトのチケットを、レーンの id ごとに分ける（レーンの並びに無いレーンのチケットは未分類。未分類のレーンを出すかは lanesOf が決める）
export function ticketsByLane(tickets: readonly Ticket[], project: Project): Readonly<Record<string, Ticket[]>> {
  const laneIds = new Set(project.lanes.flatMap(l => (l.kind === "lane" ? [l.id] : [])))
  const out: Record<string, Ticket[]> = {}
  for (const t of tickets) {
    if (t.project !== project.id) continue
    const lane = laneIds.has(t.lane) ? t.lane : UNSORTED
    out[lane] = [...(out[lane] ?? []), t]
  }
  return out
}

// チケット ticket のチケットカードがプロジェクト project のタスクボードに出るか: レーンの並びにあるレーンか、未分類が出ているとき
export function hasCard(project: Project, ticket: Pick<Ticket, "lane">): boolean {
  const inLane = project.lanes.some(l => l.kind === "lane" && l.id === ticket.lane)
  return inLane || project.lanes.some(l => l.kind === "unsorted" && l.shown)
}

// ボード board（プロジェクトボードかストーリーのボード）のレーンごとのチケットと、出すレーン（絞りの間は、絞りに合うチケットのある未分類も出す）。
// tickets は絞りに合うチケット（絞っていなければ全部）
export function laneViewOf(
  project: Project,
  board: ShownBoard,
  tickets: readonly Ticket[],
  filter: TicketFilter | typeof NO_STATE,
): { byLane: Readonly<Record<string, Ticket[]>>; lanes: LaneInfo[] } {
  const byLane = ticketsByLane(ticketsOfBoard(tickets, board), project)
  return { byLane, lanes: lanesOf(project, isFiltering(filter) ? byLane : undefined) }
}

// 最大化しているタスクボードの、見せているボードに出すレーンの id（最大化していない・ストーリーの地図を見せている・出ていないタスクボードなら undefined）。
// shownBoards は覚えている見せているボード（board の SHOWN_BOARD）
export function lanesOfMaxBoard(
  maximized: Maximized | typeof NO_STATE,
  projects: readonly Project[],
  shownBoards: Readonly<Record<string, ShownBoard>>,
  stories: readonly Story[],
  tickets: readonly Ticket[],
  filter: TicketFilter | typeof NO_STATE,
): string[] | undefined {
  if (maximized === NO_STATE) return undefined
  const project = projects.find(p => p.id === maximized.board)
  if (!project) return undefined
  const board = shownBoardOf(shownBoards[project.id], storiesOf(stories, project.id))
  return board.kind === "map" || board.kind === "workflow"
    ? undefined
    : laneViewOf(project, board, tickets, filter).lanes.map(l => l.id)
}

// レーン lane（レーンの id か未分類）のチケットカードの大きさ: レーンの cardSize が inherit か、未分類・無いレーンなら、プロジェクトの cardSize
export function cardSizeOf(project: Project, lane: string): CardSize {
  const row = project.lanes.find(l => l.kind === "lane" && l.id === lane)
  return row?.kind === "lane" && row.cardSize !== INHERIT_CARD_SIZE ? row.cardSize : project.cardSize
}
