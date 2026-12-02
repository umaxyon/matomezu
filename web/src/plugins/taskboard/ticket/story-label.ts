// 画面のチケットの番号の見せ方: ストーリーがあれば、その番号と # を頭に付ける（例 S01#M-0001。ストーリー無しや無いストーリーは番号だけ）
import type { Project } from "../project"
import { type Story, storyLabel } from "../story"
import { storyOf } from "../story/shown"
import { storyTicketLabel, ticketLabel } from "./label"

export function ticketLabelWithStory(
  ticket: { project: string; number: number; story?: string | undefined },
  project: Pick<Project, "prefix" | "storyPrefix"> | undefined,
  stories: readonly Story[],
): string {
  const story = storyOf(ticket, stories)
  const label = ticketLabel(project?.prefix ?? "", ticket.number)
  return storyTicketLabel(story && storyLabel(project?.storyPrefix ?? "", story.number), label)
}
