// 再起動後はプロセスがないので、git の作業フォルダと、最後の会話の参加記録を突き合わせる。
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { git } from "./git-main"
import { lastModel, latestTranscript, workroomOf } from "./sessions"

export const desktopRooms = ["sub7_desk", "sub8_desk", "codex_desk", "grok_work"]

export function terminalRoom(room: string): boolean {
  return /^(sub\d+_work|qa\d+_\w+)$/.test(room)
}

type Session = { file: string; time: number; id?: string }
export type RebootSub = { cwd: string; room: string } & (
  | { program: "codex"; id: string }
  | { program: "claude"; model?: string }
)

// 大きな会話の本体は候補を絞ってから読む。先頭の session_meta で子エージェントと別の作業フォルダを除く。
export async function latestCliSessions(
  dir: string,
  trees: Set<string>,
  errors: string[],
): Promise<Map<string, Session>> {
  const found = new Map<string, Session>()
  if (!existsSync(dir)) return found
  let files: string[]
  try {
    files = readdirSync(dir, { recursive: true, encoding: "utf8" })
  } catch (e) {
    errors.push(`[${dir}] ${e}`)
    return found
  }
  for (const name of files) {
    if (!name.endsWith(".jsonl")) continue
    const file = join(dir, name)
    const input = createReadStream(file)
    try {
      for await (const line of createInterface({ input })) {
        const { type, payload } = JSON.parse(line)
        if (type !== "session_meta" || payload?.source !== "cli" || !trees.has(payload.cwd)) break
        const time = statSync(file).mtimeMs
        if (time > (found.get(payload.cwd)?.time ?? 0)) found.set(payload.cwd, { file, time, id: payload.id })
        break
      }
    } catch (e) {
      if (!(e instanceof SyntaxError) && (e as NodeJS.ErrnoException).code !== "ENOENT") errors.push(`[${file}] ${e}`)
    } finally {
      input.destroy()
    }
  }
  return found
}

export function codexRoom(text: string): string | undefined {
  let room: string | undefined
  for (const line of text.split("\n")) {
    if (!line.includes("You joined matomezu. Workroom name:")) continue
    try {
      const { type, payload } = JSON.parse(line)
      if (type !== "response_item" || payload?.role !== "developer") continue
      for (const block of payload.content) {
        const match = block.text?.match(/^You joined matomezu\. Workroom name: (\S+)$/m)
        if (match) room = match[1]
      }
    } catch {
      // 書きかけの行は次回読む。
    }
  }
  return room
}

export function lastSub(cwd: string, claude?: Session, codex?: Session): RebootSub | undefined {
  if (codex && (!claude || codex.time >= claude.time)) {
    const room = codexRoom(readFileSync(codex.file, "utf8"))
    if (room && terminalRoom(room)) return { cwd, room, program: "codex", id: codex.id ?? "" }
  } else if (claude) {
    const text = readFileSync(claude.file, "utf8")
    const room = workroomOf(text)
    if (room && terminalRoom(room)) return { cwd, room, program: "claude", model: lastModel(text) }
  }
}

export async function discoverSubs() {
  const trees = new Set(
    git(process.cwd(), "worktree", "list", "--porcelain", "-z")
      .split("\0")
      .filter(line => line.startsWith("worktree "))
      .map(line => line.slice(9))
      .filter(existsSync),
  )
  const errors: string[] = []
  const sessions = await latestCliSessions(join(homedir(), ".codex", "sessions"), trees, errors)
  const subs = []
  for (const cwd of trees) {
    try {
      const file = latestTranscript(cwd)
      const sub = lastSub(cwd, file ? { file, time: statSync(file).mtimeMs } : undefined, sessions.get(cwd))
      if (sub) subs.push(sub)
    } catch (e) {
      errors.push(`[${cwd}] 会話の記録を読めません: ${e}`)
    }
  }
  return { subs, errors }
}

export function resumeCommand(id: string): string {
  if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) throw new Error("Codex の会話 id が不正です")
  return `matomezu run codex resume ${id}`
}

// 過去の出力に残った拒否の文ではなく、現在の画面で判断する。
export async function waitForCodex(
  screen: () => Promise<string>,
  retry: () => Promise<void>,
  sleep: (ms: number) => Promise<unknown>,
): Promise<void> {
  const locked = (frame: string) =>
    /This conversation is open in another app/i.test(frame.replace(/\s+/g, " ")) &&
    /\br\b.{0,25}(retry|try again)|(?:retry|try again).{0,25}\br\b/i.test(frame)
  let retries = 0
  for (let i = 0; i < 60; i++) {
    const frame = await screen()
    if (locked(frame)) {
      if (retries >= 4) throw new Error("Codex の会話が別のアプリで開かれています。再試行しても開けませんでした")
      await sleep(30_000)
      const current = await screen()
      if (locked(current)) {
        await retry()
        retries++
      }
    } else if (/^\s*›/m.test(frame)) return
    await sleep(2000)
  }
  throw new Error("Codex の入力待ちを確認できません。新しい端末を確認してください")
}
