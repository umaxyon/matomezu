// 参加者の対象の定義（参加者は AI のセッションが入る記録で、要求中か、受け入れ済みでワークルームに入っている）と、参加を利用者に伝える文の鍵
import { z } from "zod"
import { PARTICIPANT_STATES } from "../../../core/def/subject"
import { kit } from "../kit"
import { ADE_WORKSPACE, AI_UI } from "./ai-ui"
import { WORKROOM, WORKROOM_NAME_MAX } from "./workroom"

export const PARTICIPANT = kit.defineSubject({
  id: "participant",
  title: "participant",
  aiDescription:
    "A participant: an AI session that asked to join (requested) or was accepted into a workroom (joined, with the workroom's id).",
  role: "participants",
  record: z
    .strictObject({
      id: z.string().min(1),
      state: z.enum(PARTICIPANT_STATES),
      ai: z.string(), // AI のプログラムが MCP で名乗った名前と版（claude-code 2.1.332・codex-mcp-client 0.172.0 など）
      model: z.string(),
      reportedModel: z.string().optional(), // 参加後、フックか MCP が最後に知らせたモデル
      env: z.string(), // 環境名
      sessionName: z.string(), // 元のセッション名（空でもよい）
      link: z.string().min(1), // 使い捨ての join の link（画面には出さない。同じ link の要求は 1 人にまとまる）
      wantedName: z.string().trim().min(1).max(WORKROOM_NAME_MAX).optional(), // 要求中が入りたいワークルームの名前
      adeWorkspace: ADE_WORKSPACE.optional(), // 要求中が添えた、ADE のワークスペースの名前（受け入れるときに見せる）
      aiUi: AI_UI.optional(), // AI の UI（分からなければ無い。受け入れても残し、頼み直しで書き換わる）
      workroom: z.string().min(1).optional(), // 入っているワークルームの id（joined だけ）
      requestedAt: z.string(),
      joinedAt: z.string().optional(), // 受け入れた時点（joined だけ）
    })
    .refine(p => {
      if (p.state === "requested") return p.workroom === undefined && p.joinedAt === undefined
      const accepted = p.joinedAt !== undefined && p.wantedName === undefined && p.adeWorkspace === undefined
      return accepted && (p.state === "joined" ? p.workroom !== undefined : p.workroom === undefined)
    }),
  refers: p => (p.workroom === undefined ? [] : [{ subject: WORKROOM.id, id: p.workroom }]),
  keys: {
    link: { type: "text", of: p => p.link },
    state: { type: "text", of: p => p.state },
    workroom: { type: "text", of: p => p.workroom },
  },
})

// 参加を利用者に伝える文の鍵（常駐がUserPromptSubmit のフックで使う）
export const JOINED_MESSAGE = kit.message("Joined matomezu. Workroom name: {name}")

// ワークルーム room に入っている参加者の索引キーを読む宣言
export const readsParticipantsIn = (room: string) => ({
  subject: PARTICIPANT.id,
  where: [{ key: "workroom" as const, eq: room }],
  keysOnly: true as const,
})
