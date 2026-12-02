// ストーリーの見せ方の決め事（見た目でない。レコードから、画面に出す物を決める）: プロジェクトのストーリーの並び・チケットのストーリー・選びの文字・
// タスクボードが見せている物（ストーリーの地図・プロジェクトボード・ストーリーのボード）とそのチケット・ストーリーの矢印・ストーリーの様子。
// 消したストーリーやほかのプロジェクトのストーリーを指しているチケットは書き換えず、ここで「ストーリー無し」と読み替える（チケットの番号の見せ方は ticket/story-label）
import { inDoneLane, inWorkingLane } from "../project"
import { type Story, storyLabel } from "./story"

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

// タスクボードが見せている物: ストーリーの地図・プロジェクトボード（プロジェクトの全部のチケット）・ストーリーのボード（そのストーリーのチケットだけ）
export const STORY_MAP_SHOWN = { kind: "map" } as const
export const PROJECT_BOARD_SHOWN = { kind: "project" } as const
export type ShownBoard = typeof STORY_MAP_SHOWN | typeof PROJECT_BOARD_SHOWN | { kind: "story"; story: string }

// 今見せる物: 覚えている物（無ければストーリーの地図）。見せていたストーリーが無くなっていれば、ストーリーの地図に戻る
export function shownBoardOf(remembered: ShownBoard | undefined, stories: readonly Story[]): ShownBoard {
  if (remembered === undefined) return STORY_MAP_SHOWN
  if (remembered.kind === "story" && !stories.some(s => s.id === remembered.story)) return STORY_MAP_SHOWN
  return remembered
}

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

// ストーリーの進捗の数: 全部のチケットの数と、完了のレーン doneLane があれば、そのレーンのチケットの数
export function progressOf(
  tickets: readonly { lane: string }[],
  doneLane: string | undefined,
): { all: number; done?: number } {
  return doneLane === undefined
    ? { all: tickets.length }
    : { all: tickets.length, done: tickets.filter(t => t.lane === doneLane).length }
}

type LanesOf = { doneLane?: string | undefined; lanes: readonly { kind: string; id?: string; working?: true }[] }

// ストーリーの様子: 閉じた・進行中（チケットが 1 枚でも作業中のレーンか完了のレーンにある）・開始前（ほか。チケットが無いときも）
export type StoryState = "not-started" | "in-progress" | "closed"
export function storyStateOf(story: Story, tickets: readonly { lane: string }[], project: LanesOf): StoryState {
  if (story.closed) return "closed"
  return tickets.some(t => inWorkingLane(project, t.lane) || inDoneLane(project, t.lane))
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
