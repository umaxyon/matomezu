// ストーリーの見せ方の決め事（見た目でない。レコードから、画面に出す物を決める）: プロジェクトのストーリーの並び・チケットのストーリー・選びの文字・ボードで選んだストーリーのチケット。
// 消したストーリーやほかのプロジェクトのストーリーを指しているチケットは書き換えず、ここで「ストーリー無し」と読み替える（チケットの番号の見せ方は ticket/story-label）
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

// ストーリーを選んでいないとき（プロジェクト全体のボード）の値
export const WHOLE_PROJECT = "all"

// ボードで選んでいるストーリー chosen（WHOLE_PROJECT ならプロジェクト全体）のチケットだけを残す。選んだストーリーが無くなっていれば全体
export function ticketsOfStory<T extends { project: string; story?: string | undefined }>(
  tickets: readonly T[],
  chosen: string,
  stories: readonly Story[],
): readonly T[] {
  if (chosen === WHOLE_PROJECT || !stories.some(s => s.id === chosen)) return tickets
  return tickets.filter(t => t.story === chosen)
}
