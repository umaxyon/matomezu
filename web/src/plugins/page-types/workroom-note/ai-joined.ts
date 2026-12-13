// 参加した AI に、ノートのページを中身ごと渡す形（base の aiJoinedPage）: 1 行ずつ、行の id と「N 日前」を添えて新しい順に。
// どちらのノートに何を書くかはアクションの説明に 1 度だけ書き（actions.ts）、ここでは指すだけ
import { idInText } from "../../../plugin-api"
import type { AiJoinedPage } from "../../base"
import { kit } from "./kit"
import { daysAgo, linesOfPage, NOTE_LINE, noteCharsOf } from "./line"
import type { NoteKind } from "./note"
import { LIMIT_SETTINGS, limitOf } from "./settings"

const ago = (days: number) => (days === 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`)

export const NOTE_AI_JOINED: AiJoinedPage = {
  hint: `Its workroom note and operations note follow (each line: [line id] when written: text). Change them with ${kit.name("note-line-add")}, ${kit.name("note-line-update")} and ${kit.name("note-line-remove")} (they take no on), as note-line-add tells.`,
  reads: [NOTE_LINE.id],
  readsSettings: Object.values(LIMIT_SETTINGS),
  textOf: (page, read, setting, now) => {
    // ページのフィールド which（タイプがこのページにだけ渡すので、形は note.ts の NOTE_KIND のとおり）
    // 区分は上限の設定の在る物（どれでもなければ workroom）
    const kind: NoteKind =
      typeof page.which === "string" && Object.hasOwn(LIMIT_SETTINGS, page.which)
        ? (page.which as NoteKind)
        : "workroom"
    const lines = typeof page.id === "string" ? linesOfPage(read, page.id) : []
    const characters = noteCharsOf(lines)
    const limit = limitOf(kind, setting(LIMIT_SETTINGS[kind]))
    const head = `${typeof page.title === "string" ? page.title : kind} (kind ${kind}, page ${idInText(String(page.id))}, ${characters} of ${limit} characters)`
    const text =
      lines.length === 0
        ? `${head}: no lines.`
        : [`${head}:`, ...lines.map(l => `[${idInText(l.id)}] ${ago(daysAgo(l.at, now))}: ${l.text}`)].join("\n")
    return { text, characters, limit }
  },
}
