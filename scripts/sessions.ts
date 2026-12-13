// Claude Code の会話の記録（~/.claude/projects の jsonl）を読む部品。どのモデルで話したか・最後の返事・参加したワークルームを読む。
// restart-subs.ts（サブを出直させる）と merge-request.ts（頼んだワークルームを決める）が使う
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

// Claude Code が会話の記録を置くフォルダ（作業フォルダの英数字以外を - にした名前）
export function projectDir(cwd: string, home = homedir()): string {
  return join(home, ".claude", "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"))
}

type Entry = { type?: string; subtype?: string; timestamp?: string; message?: { model?: string; content?: unknown } }

function entries(jsonl: string): Entry[] {
  return jsonl.split("\n").flatMap(line => {
    if (!line.trim()) return []
    try {
      return [JSON.parse(line) as Entry]
    } catch {
      return []
    }
  })
}

export function lastModel(jsonl: string): string | undefined {
  const models = entries(jsonl).flatMap(e =>
    e.type === "assistant" && e.message?.model && e.message.model !== "<synthetic>" ? [e.message.model] : [],
  )
  return models.at(-1)
}

// since より後の、最後の assistant の文章
export function lastAssistantText(jsonl: string, since: number): string | undefined {
  const texts = entries(jsonl).flatMap(e => {
    if (e.type !== "assistant" || !e.timestamp || Date.parse(e.timestamp) <= since) return []
    const content = e.message?.content
    if (!Array.isArray(content)) return []
    const text = content
      .flatMap(c =>
        c && typeof c === "object" && (c as { type?: string }).type === "text" ? [(c as { text: string }).text] : [],
      )
      .join("\n")
    return text.trim() ? [text] : []
  })
  return texts.at(-1)
}

type Block = { type?: string; name?: string; id?: string; tool_use_id?: string; content?: unknown }

function blocks(e: Entry): Block[] {
  const content = e.message?.content
  return Array.isArray(content) ? content.filter((c): c is Block => !!c && typeof c === "object") : []
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content.map(c => (c && typeof c === "object" ? ((c as { text?: string }).text ?? "") : "")).join("")
}

// since より後に呼んだ matomezu の join が、参加者 id を返したか（申し込み中でなく、受け入れられた）
export function joinedSince(jsonl: string, since: number): boolean {
  const all = entries(jsonl)
  const calls = new Set(
    all.flatMap(e =>
      e.type === "assistant" && e.timestamp && Date.parse(e.timestamp) > since
        ? blocks(e).flatMap(b => (b.type === "tool_use" && b.id && /matomezu__join$/.test(b.name ?? "") ? [b.id] : []))
        : [],
    ),
  )
  return all.some(e =>
    blocks(e).some(
      b => b.type === "tool_result" && calls.has(b.tool_use_id ?? "") && /"participant"/.test(resultText(b.content)),
    ),
  )
}

// 会話の記録から、参加しているワークルームの名前を読む。利用者が話しかけたときのフックが足した知らせ（英語か日本語）の最後の物、
// 無ければ参加者 id を返した最後の join に渡した workroom。ツールの入力や答えに出てくる同じ文（ファイルの中身など）は読まない
const JOINED = /(?:oined matomezu\. Workroom name|matomezu に参加しました。ワークルーム名): (\S+)/

type Attachment = { type?: string; attachment?: { type?: string; content?: unknown } }

// 前の会話（/clear で置き換えた会話）から参加者を移したときに、サーバーがフックの知らせの頭に付ける文（internal/server の carriedText）
export const CARRIED = "This conversation continues an earlier one it replaced"

// 会話の記録で、フックが足した「参加しました」の知らせのワークルーム名（since より後の物だけ。since が無ければ全部）。
// carried なら、前の会話から移した知らせ（CARRIED の付いた物）だけ
function toldWorkrooms(jsonl: string, since?: number, carried = false): string[] {
  return jsonl.split("\n").flatMap(line => {
    if (!line.includes("hook_additional_context")) return []
    try {
      const e = JSON.parse(line) as Attachment & { timestamp?: string }
      const a = e.attachment
      if (a?.type !== "hook_additional_context" || !Array.isArray(a.content)) return []
      if (since !== undefined && !(e.timestamp && Date.parse(e.timestamp) > since)) return []
      return a.content.flatMap(c =>
        typeof c === "string" && (!carried || c.includes(CARRIED))
          ? [JOINED.exec(c)?.[1]].filter(w => w !== undefined)
          : [],
      )
    } catch {
      return []
    }
  })
}

// since より後に、ターンの始まりのフックが参加を伝えたか（セッションと参加者を結んだ）
export function toldJoinedSince(jsonl: string, since: number): boolean {
  return toldWorkrooms(jsonl, since).length > 0
}

// since より後に、ターンの始まりのフックが「前の会話から移した」と伝えた参加のワークルーム名（最後の物。新しく join した知らせは読まない）
export function carriedWorkroomSince(jsonl: string, since: number): string | undefined {
  return toldWorkrooms(jsonl, since, true).at(-1)
}

// since より後に始まったターンが終わったか: since より後の会話の記録（user・assistant・system）の最後が、ターンの終わりの記録（system の turn_duration。stop のフックのあとに書かれる）か。
// 終わったあとにバックグラウンドの作業の知らせで次のターンが始まれば、そのターンが終わるまで終わっていないとする
export function turnEndedSince(jsonl: string, since: number): boolean {
  const last = entries(jsonl)
    .filter(
      e =>
        (e.type === "user" || e.type === "assistant" || e.type === "system") &&
        e.timestamp !== undefined &&
        Date.parse(e.timestamp) > since,
    )
    .at(-1)
  return last?.type === "system" && last.subtype === "turn_duration"
}

export function workroomOf(jsonl: string): string | undefined {
  const told = toldWorkrooms(jsonl)
  if (told.length > 0) return told.at(-1)
  const all = entries(jsonl)
  const asked = new Map<string, string>()
  for (const e of all)
    for (const b of blocks(e)) {
      const workroom = (b as { input?: { workroom?: unknown } }).input?.workroom
      if (b.type === "tool_use" && b.id && /matomezu__join$/.test(b.name ?? "") && typeof workroom === "string")
        asked.set(b.id, workroom)
    }
  const joined = all.flatMap(e =>
    blocks(e).flatMap(b =>
      b.type === "tool_result" && asked.has(b.tool_use_id ?? "") && /"participant"/.test(resultText(b.content))
        ? [asked.get(b.tool_use_id ?? "") as string]
        : [],
    ),
  )
  return joined.at(-1)
}

// claude のプロセスの会話の記録。Claude Code が ~/.claude/sessions/<pid>.json に書く sessionId から決める
// （公式の口ではないので、ここだけで読む。無ければ作業フォルダの最新の記録）
export function transcriptOf(pid: number, cwd: string): string | undefined {
  try {
    const { sessionId } = JSON.parse(readFileSync(join(homedir(), ".claude", "sessions", `${pid}.json`), "utf8")) as {
      sessionId?: string
    }
    const file = sessionId ? join(projectDir(cwd), `${sessionId}.jsonl`) : undefined
    if (file && existsSync(file)) return file
  } catch {}
  return latestTranscript(cwd)
}

// 作業フォルダ cwd の会話の記録のうち、最後に書かれた物
export function latestTranscript(cwd: string): string | undefined {
  const dir = projectDir(cwd)
  try {
    const files = readdirSync(dir).filter(f => f.endsWith(".jsonl"))
    return files.map(f => join(dir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
  } catch {
    return undefined
  }
}
