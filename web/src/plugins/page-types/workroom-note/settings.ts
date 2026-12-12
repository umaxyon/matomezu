// ノートの字数の上限（利用者の設定の項目）: 行を足す・直す・移すとき、書いたあとのノートの字数がこれを超えれば断る（消すことと、超えたノートから移すことは断らない）
import { z } from "zod"
import type { UserSettingId } from "../../../plugin-api"
import { kit } from "./kit"
import type { NoteKind } from "./note"

const LIMIT = z.number().int().min(200).max(50_000)
// 区分ごとの既定の上限
const DEFAULT_LIMITS: Readonly<Record<NoteKind, number>> = {
  workroom: 3000,
  operations: 2000,
  admin: 2000,
  "project-admin": 2000,
}

export const WORKROOM_NOTE_LIMIT = kit.defineSetting({
  id: "workroom-note-limit",
  title: "Workroom note",
  help: kit.message("The most characters an AI can write in its workroom note"),
  schema: LIMIT,
  default: DEFAULT_LIMITS.workroom,
})

export const OPERATIONS_NOTE_LIMIT = kit.defineSetting({
  id: "operations-note-limit",
  title: "Operations note",
  help: kit.message("The most characters an AI can write in its operations note"),
  schema: LIMIT,
  default: DEFAULT_LIMITS.operations,
})

export const ADMIN_NOTE_LIMIT = kit.defineSetting({
  id: "admin-note-limit",
  title: "Administrator's note",
  help: kit.message("The most characters the administrator's AI can write in the administrator's note"),
  schema: LIMIT,
  default: DEFAULT_LIMITS.admin,
})

export const PROJECT_ADMIN_NOTE_LIMIT = kit.defineSetting({
  id: "project-admin-note-limit",
  title: "Project administrator's note",
  help: kit.message("The most characters a project administrator's AI can write in its note"),
  schema: LIMIT,
  default: DEFAULT_LIMITS["project-admin"],
})

// 区分ごとの上限の項目
export const LIMIT_SETTINGS: Readonly<Record<NoteKind, UserSettingId>> = {
  workroom: WORKROOM_NOTE_LIMIT.id,
  operations: OPERATIONS_NOTE_LIMIT.id,
  admin: ADMIN_NOTE_LIMIT.id,
  "project-admin": PROJECT_ADMIN_NOTE_LIMIT.id,
}

// 区分 kind の上限（読んだ値 value が形に合わなければ既定）
export function limitOf(kind: NoteKind, value: unknown): number {
  const parsed = LIMIT.safeParse(value)
  return parsed.success ? parsed.data : DEFAULT_LIMITS[kind]
}
