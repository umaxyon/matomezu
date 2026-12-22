// ストーリーの見せ方の決め事（見た目でない。レコードから、画面に出す物を決める）: プロジェクトのストーリーの並び・チケットのストーリー・選びの文字・
// タスクボードが見せている物（ストーリーの地図・プロジェクトボード・ストーリーのボード・ワークフロー）とそのチケット・ストーリーの矢印とその線・ストーリーの進捗・ストーリーの様子。
// ほかのプロジェクトのストーリーを指しているチケットは、ここで「ストーリー無し」とする（消したストーリーは、消えた先の片付けでチケットから外れる。チケットの番号の見せ方は ticket/story-label）
import { sectorPath } from "../../base"
import { inDoneLane, inOngoingLane, inWorkingLane, UNSORTED } from "../project"
import { arrowRoute, nearRoute, type Point } from "./map-geometry"
import { type Story, storyLabel } from "./story"
import { arrowShape } from "./story-map"

// プロジェクト project のストーリーを、番号の順に
export const storiesOf = (stories: readonly Story[], project: string): Story[] =>
  stories.filter(s => s.project === project).sort((a, b) => a.number - b.number)

// チケット ticket のストーリー（ストーリー無し・無いストーリー・ほかのプロジェクトのストーリーは undefined）
export function storyOf(ticket: { project: string; story?: string | undefined }, stories: readonly Story[]) {
  if (ticket.story === undefined) return undefined
  return stories.find(s => s.id === ticket.story && s.project === ticket.project)
}

// 選びに並べるストーリーの文字: 番号と名前（閉じたストーリーには ✓）
export const storyChoiceLabel = (storyPrefix: string, s: Story): string =>
  `${storyLabel(storyPrefix, s.number)} ${s.name}${s.closed ? " ✓" : ""}`

// タスクボードが見せている物: ストーリーの地図・プロジェクトボード（プロジェクトの全部のチケット）・ストーリーのボード（そのストーリーのチケットだけ）・ワークフロー
export const STORY_MAP_SHOWN = { kind: "map" } as const
export const PROJECT_BOARD_SHOWN = { kind: "project" } as const
export type ShownBoard =
  | typeof STORY_MAP_SHOWN
  | typeof PROJECT_BOARD_SHOWN
  | { kind: "workflow" }
  | { kind: "story"; story: string }

// 見せる物の上下の並び（題の帯の切り替えのバッジの左が上、右が下）: プロジェクトボード・ストーリーのボード・ストーリーの地図の順
const BOARD_ROWS: Record<ShownBoard["kind"], number> = { project: 0, workflow: 1, story: 1, map: 2 }

// from から to に替えるとき、to がどちらから入ってくるか（同じ段の間〈ストーリーのボードどうし〉は滑らせない）
export type SlideFrom = "above" | "below" | "none"
export function slideFrom(from: ShownBoard, to: ShownBoard): SlideFrom {
  const d = BOARD_ROWS[to.kind] - BOARD_ROWS[from.kind]
  return d < 0 ? "above" : d > 0 ? "below" : "none"
}

// 見せる物の見分け（ストーリーのボードは、ストーリーごとに別）
export const shownKey = (shown: ShownBoard): string => (shown.kind === "story" ? `story:${shown.story}` : shown.kind)

// 今見せる物: 覚えている物（無ければプロジェクトボード）。見せていたストーリーが無くなっていれば、プロジェクトボードに戻る
export function shownBoardOf(remembered: ShownBoard | undefined, stories: readonly Story[]): ShownBoard {
  if (remembered === undefined) return PROJECT_BOARD_SHOWN
  if (remembered.kind === "story" && !stories.some(s => s.id === remembered.story)) return PROJECT_BOARD_SHOWN
  return remembered
}

// プロジェクトごとの見せている物 now の、プロジェクト project を board にした物
export const withShownBoard = (
  now: Readonly<Record<string, ShownBoard>>,
  project: string,
  board: ShownBoard,
): Readonly<Record<string, ShownBoard>> => ({ ...now, [project]: board })

// 見せている物 shown（覚えていなければ undefined）に、ストーリー story のチケット（ストーリー無しは undefined）のカードが並ぶか
const boardShowsTicketOf = (shown: ShownBoard | undefined, story: string | undefined): boolean =>
  shown?.kind === "project" || (shown?.kind === "story" && shown.story === story)

// プロジェクトごとの見せている物 now の、チケット tickets のどれかのカードが並ばないプロジェクトを、プロジェクトボードにした物（チケットの無いプロジェクトは触らない）
export function withTicketsShown(
  now: Readonly<Record<string, ShownBoard>>,
  tickets: readonly { project: string; story?: string | undefined }[],
): Readonly<Record<string, ShownBoard>> {
  const hidden = tickets.filter(t => !boardShowsTicketOf(now[t.project], t.story)).map(t => t.project)
  if (hidden.length === 0) return now
  const next = { ...now }
  for (const project of hidden) next[project] = PROJECT_BOARD_SHOWN
  return next
}

// チケット ticket のストーリーのボード（ストーリー無し・無いストーリー・ほかのプロジェクトのストーリーは undefined。stories はプロジェクトのストーリー）
export function storyBoardOf(
  ticket: { project: string; story?: string | undefined },
  stories: readonly Story[],
): ShownBoard | undefined {
  const story = storyOf(ticket, stories)
  return story === undefined ? undefined : { kind: "story", story: story.id }
}

// チケットの右クリックで替える先 to（無ければ undefined）を、今見せている物 shown と比べて、替えられる物だけにする（もう見せている物は undefined）
export const switchedBoard = (to: ShownBoard | undefined, shown: ShownBoard): ShownBoard | undefined =>
  to === undefined || shownKey(to) === shownKey(shown) ? undefined : to

// ボード shown（ストーリーの地図でない物）に並べるチケット
export function ticketsOfBoard<T extends { story?: string | undefined }>(
  tickets: readonly T[],
  shown: ShownBoard,
): readonly T[] {
  return shown.kind === "story" ? tickets.filter(t => t.story === shown.story) : tickets
}

// ストーリーの地図に描く矢印（stories はプロジェクトのストーリー。矢印の先を、元と先のストーリーの組にする）
export function arrowsOf(stories: readonly Story[]): { from: Story; to: Story }[] {
  const byId = new Map(stories.map(s => [s.id, s]))
  return stories.flatMap(from =>
    from.links.flatMap(id => {
      const to = byId.get(id)
      return to ? [{ from, to }] : []
    }),
  )
}

// ストーリーの地図に描く矢印の線: 両向きは 1 本の線の両端に矢じり（both、arrows は 2 本）。
// カードに塞がれた矢印は無い（story-add・story-update が外す）ので描かない
export interface ArrowLine {
  key: string
  both: boolean
  arrows: { from: string; to: string }[]
  points: Point[]
}
export function arrowLinesOf(stories: readonly Story[]): ArrowLine[] {
  const cells = stories.map(s => s.pos)
  return arrowsOf(stories).flatMap(({ from, to }) => {
    const both = to.links.includes(from.id)
    if (both && from.id > to.id) return []
    const shape = arrowShape(from.pos, to.pos, cells)
    if (shape === undefined) return []
    const arrows = both
      ? [
          { from: from.id, to: to.id },
          { from: to.id, to: from.id },
        ]
      : [{ from: from.id, to: to.id }]
    return [{ key: `${from.id}>${to.id}`, both, arrows, points: arrowRoute(from.pos, to.pos, shape) }]
  })
}

// 面の上の点 p を押したときに選ぶ矢印: そこから tol 以内を通る線の矢印のうち、外せる物（元のストーリーが unlinkable にある）全部
export const arrowsAt = (
  lines: readonly ArrowLine[],
  p: Point,
  tol: number,
  unlinkable: ReadonlySet<string>,
): { from: string; to: string }[] =>
  lines
    .filter(l => nearRoute(l.points, p, tol))
    .flatMap(l => l.arrows)
    .filter(a => unlinkable.has(a.from))

// ストーリーの進捗のレーンごとの枚数（円グラフの扇と地図のストーリーカードの棒）: レーンの並びの順に、チケットのある物だけ。
// 未分類の行（隠していても）と、無いレーンを指すチケットは未分類に数える。役は色を決める: 作業中のレーン・完了のレーン・ほか。
// 同じ役が並ぶと境目が見えないので、続く 2 つ目には alt を付ける（淡く描く）
type LaneRole = "working" | "done" | "other"
export interface LaneCount {
  key: string // レーンの id（未分類は unsorted）
  name: string | undefined // レーンの名前（未分類は undefined）
  role: LaneRole
  count: number
  alt: boolean
}
type LaneRows = {
  doneLane?: string | undefined
  workingLane?: string | undefined
  lanes: readonly ({ kind: "lane"; id: string; name: string } | { kind: "unsorted" })[]
}
export function laneCountsOf(tickets: readonly { lane: string }[], project: LaneRows): LaneCount[] {
  const known = new Set(project.lanes.flatMap(l => (l.kind === "lane" ? [l.id] : [])))
  const counts = new Map<string, number>()
  for (const t of tickets) {
    const key = known.has(t.lane) ? t.lane : UNSORTED
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const out: LaneCount[] = []
  for (const l of project.lanes) {
    const key = l.kind === "lane" ? l.id : UNSORTED
    const count = counts.get(key) ?? 0
    if (count === 0) continue
    const role: LaneRole =
      l.kind === "lane" && inDoneLane(project, l.id)
        ? "done"
        : l.kind === "lane" && inWorkingLane(project, l.id)
          ? "working"
          : "other"
    const prev = out.at(-1)
    out.push({
      key,
      name: l.kind === "lane" ? l.name : undefined,
      role,
      count,
      alt: prev !== undefined && prev.role === role && !prev.alt,
    })
  }
  return out
}

// 進捗の数: 全部のチケットの数と、完了のレーンがあれば、そのレーンのチケットの数
export function progressOf(counts: readonly LaneCount[], doneLane: string | undefined): { all: number; done?: number } {
  const all = counts.reduce((a, c) => a + c.count, 0)
  if (doneLane === undefined) return { all }
  return { all, done: counts.find(c => c.role === "done")?.count ?? 0 }
}

// 進捗の円グラフの扇: 半径 r の円に、レーンごとの枚数の扇を 12 時から右回りに（チケットが無ければ扇は無い）
export function pieSlicesOf(counts: readonly LaneCount[], r: number): (LaneCount & { d: string })[] {
  const all = counts.reduce((a, c) => a + c.count, 0)
  let at = 0
  return counts.map(c => {
    const a0 = (at / all) * 2 * Math.PI
    at += c.count
    return { ...c, d: sectorPath(r, r, r, a0, (at / all) * 2 * Math.PI) }
  })
}

type LanesOf = Parameters<typeof inOngoingLane>[0]

// ストーリーの様子: 閉じた・進行中（チケットが 1 枚でも、始めた作業の続いているレーン（inOngoingLane）か完了のレーンにある）・開始前（ほか。チケットが無いときも）
export type StoryState = "not-started" | "in-progress" | "closed"
export function storyStateOf(story: Story, tickets: readonly { lane: string }[], project: LanesOf): StoryState {
  if (story.closed) return "closed"
  return tickets.some(t => inOngoingLane(project, t.lane) || inDoneLane(project, t.lane))
    ? "in-progress"
    : "not-started"
}

// 画面から閉じられるか（［終了させる］を出すか）: 閉じていず、チケットが 1 枚以上あって全部が完了のレーンにある。
// 完了のレーンが無いプロジェクトでは、全部が完了かを決められないので、閉じていなければいつも
export function finishable(story: Story, tickets: readonly { lane: string }[], project: LanesOf): boolean {
  if (story.closed) return false
  if (project.doneLane === undefined) return true
  return tickets.length > 0 && tickets.every(t => inDoneLane(project, t.lane))
}
