// 開発の常駐を立て直すときと、integration の常駐がどのコミットを含むかを答えるときの照合
import { createHash } from "node:crypto"
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { runs } from "./proc"

type Server = { url: string; pid: number; token: string }

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export function serverOf(home: string): Server | undefined {
  try {
    const s = JSON.parse(readFileSync(join(home, "server.json"), "utf8")) as Server
    if (!Number.isSafeInteger(s.pid) || s.pid <= 0 || !/^http:\/\/127\.0\.0\.1:\d+\/$/.test(s.url) || !s.token) return
    return alive(s.pid) ? s : undefined
  } catch {
    return
  }
}

async function call(s: Server, action: "ping" | "stop") {
  const res = await fetch(`${s.url}api/${action}`, {
    method: action === "ping" ? "GET" : "POST",
    headers: { Authorization: `Bearer ${s.token}` },
    redirect: "error",
    signal: AbortSignal.timeout(2000),
  })
  if (!res.ok) throw new Error(`api/${action}: ${res.status}`)
  return (await res.json()) as { pid?: number }
}

// PID が再利用されても別の起動と分かるように、起動ごとの合言葉のハッシュを添える
const stamp = (s: Server) => createHash("sha256").update(s.token).digest("hex")

export function writeHead(home: string, head: string, s: Server) {
  writeFileSync(join(home, "dev-head"), `${head}\n${stamp(s)}\n`)
}

export async function runningHead(home: string, s: Server): Promise<string> {
  try {
    const [head, mark] = readFileSync(join(home, "dev-head"), "utf8").split("\n")
    if (head && mark === stamp(s) && (await call(s, "ping")).pid === s.pid) return head
  } catch {
    // 作り直し中など、動いている常駐を確かめられない
  }
  return ""
}

// Windows は動いている実行ファイルを上書きできないので、名前を変えてよける（internal/home/app.go と同じ）。
// 置けなければ名前を戻し、どの OS でも動いている常駐を止めない
export function placeDev(fresh: string, exe: string, windows = process.platform === "win32") {
  const old = `${exe}.old-${crypto.randomUUID()}`
  if (windows) renameSync(exe, old)
  try {
    renameSync(fresh, exe)
  } catch (e) {
    if (windows) renameSync(old, exe)
    throw e
  }
  return () => {
    if (!windows) return
    try {
      rmSync(old)
    } catch {
      // AI の会話などでまだ使っている実行ファイルは消せない
    }
  }
}

export const runningExe = (pid: number, exe: string) => process.platform !== "linux" || runs(pid, exe)

// 自分が起こした子が答えるまで監視を始めない。立て直す間に AI の会話が同じ保管庫で
// 先に常駐を起こしたときだけ、その常駐を止めて自分の引数で起こし直す
export async function startDev(
  home: string,
  exe: string,
  spawn: () => Bun.Subprocess,
  replacing: boolean,
): Promise<Server> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const child = spawn()
    const deadline = Date.now() + 30_000
    let exitedAt = 0
    while (Date.now() < deadline) {
      const s = serverOf(home)
      if (s?.pid === child.pid && child.exitCode === null) {
        if (!runningExe(child.pid, exe)) throw new Error("常駐の実行ファイルが置いた物と違う")
        if ((await call(s, "ping")).pid === child.pid) return s
      }
      if (child.exitCode !== null || child.signalCode !== null) {
        if (!replacing || attempt === 2) throw new Error("常駐を起動できなかった")
        if (s) {
          await call(s, "stop")
          // server.json が消えても保管庫の鍵をまだ持っていることがある
          while (alive(s.pid) && Date.now() < deadline) await Bun.sleep(50)
          break
        }
        // 鍵を取った常駐が server.json を書く前か、鍵を放す直前に子が終わった
        if (!exitedAt) exitedAt = Date.now()
        if (Date.now() - exitedAt >= 2000) break
      }
      await Bun.sleep(50)
    }
    if (Date.now() >= deadline) throw new Error("常駐の起動または停止が時間切れになった")
  }
  throw new Error("常駐を立て直せなかった")
}
