// プロジェクトに新しく書く伝言に添えられる依頼アクション: チケットを足す（ticket-add）。利用者が選べる引数は、レーン（完了のレーンを除き、未分類を含む）・
// ストーリー（閉じていないストーリー）・タグ（有効なタグ。いくつでも）。閉じたプロジェクトには添えない（チケットを足せない）
import type { NoteRequestChoice, NoteRequestOffer } from "../../base"

type Option = NoteRequestChoice["options"][number]

import { kit } from "../kit"
import { storyLabel } from "../story/label"

// プロジェクトの種類とストーリーの種類は互いを読むので、ストーリーの種類と ticket-add は名前で書く
const STORY_SUBJECT = kit.name("story")
export const TICKET_ADD_ACTION = kit.name("ticket-add")
export const NOTE_REQUESTS_READS = [STORY_SUBJECT] as const

// プロジェクトのうち、ここで読む物（プロジェクトの種類がこのファイルを読むので、型も自分で書く）
interface ProjectRow {
  id: string
  closed: boolean
  storyPrefix: string
  doneLane?: string
  lanes: readonly ({ kind: "lane"; id: string; name: string } | { kind: "unsorted" })[]
  tags: readonly { id: string; name: string; enabled: boolean }[]
}

// ストーリーのうち、ここで読む物
interface StoryRow {
  id: string
  number: number
  name: string
  closed?: boolean
}

export function projectNoteRequests(
  project: ProjectRow,
  read: { find(subject: string, where: readonly { key: string; eq: string }[]): readonly unknown[] },
): readonly NoteRequestOffer[] {
  if (project.closed) return []
  const lanes: NoteRequestChoice = {
    arg: "lane",
    label: kit.message("Request lane"),
    pick: "one",
    options: project.lanes.flatMap((l): Option[] =>
      l.kind === "unsorted"
        ? [{ label: { message: kit.message("Unsorted") }, value: "unsorted" }]
        : l.id === project.doneLane
          ? []
          : [{ label: l.name, value: l.id }],
    ),
  }
  const stories = (read.find(STORY_SUBJECT, [{ key: "project", eq: project.id }]) as readonly StoryRow[])
    .filter(s => !s.closed)
    .sort((a, b) => a.number - b.number)
  const story: NoteRequestChoice = {
    arg: "story",
    label: kit.message("Request story"),
    pick: "one",
    options: stories.map(s => ({ label: `${storyLabel(project.storyPrefix, s.number)} ${s.name}`, value: s.id })),
  }
  const tags: NoteRequestChoice = {
    arg: "tags",
    label: kit.message("Request tags"),
    pick: "many",
    options: project.tags.filter(t => t.enabled).map(t => ({ label: t.name, value: t.id })),
  }
  return [
    {
      action: TICKET_ADD_ACTION as NoteRequestOffer["action"],
      choices: [lanes, ...(stories.length > 0 ? [story] : []), ...(tags.options.length > 0 ? [tags] : [])],
    },
  ]
}
