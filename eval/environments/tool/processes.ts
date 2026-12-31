// tmux も /proc も無い OS で、この回に起動した物だけを見分けて止める。
// id は使い回されるので、作られた時刻との組で覚え、両方が合う物だけを止める
export interface Proc {
  pid: number
  parent: number
  born: string // 作られた時刻。並べると古い順になる字
  line: string // 実行ファイルとコマンドの引数
}
const same = (a: Proc, b: Proc) => a.pid === b.pid && a.born === b.born

// all のうち、この回の物: 前に見た物（seen）と root の子孫と、試しのフォルダ dir を引数に持つ物。root は入れない。
// 親の id が使い回されていると、親より古い「子」が見える。それは子と数えない
export function ours(all: Proc[], root: number, dir: string, seen: Proc[] = []): Proc[] {
  const plain = (s: string) => s.toLowerCase().replaceAll("\\", "/")
  const found = new Set(all.filter(p => p.pid !== root && (seen.some(s => same(s, p)) || plain(p.line).includes(plain(dir)))))
  const top = all.find(p => p.pid === root)
  for (let grew = true; grew; ) {
    grew = false
    for (const p of all) {
      if (found.has(p) || p.pid === root) continue
      const parent = all.find(q => q.pid === p.parent && (q === top || found.has(q)))
      if (parent && parent.born <= p.born) {
        found.add(p)
        grew = true
      }
    }
  }
  return [...found]
}

const WINDOWS =
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$(if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString(\'o\') })`t$($_.ExecutablePath) $($_.CommandLine -replace \'\\s+\', \' \')" }'

function list(): Proc[] {
  const cmd =
    process.platform === "win32"
      ? ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", WINDOWS]
      : ["ps", "-axo", "pid=,ppid=,lstart=,command="]
  const r = Bun.spawnSync(cmd, { stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true, env: { ...process.env, LC_ALL: "C" } })
  if (r.exitCode !== 0) throw new Error(`プロセスの一覧を読めない: ${r.stderr.toString().trim()}`)
  return parse(r.stdout.toString(), process.platform).filter(p => p.pid !== r.pid)
}
export function parse(out: string, platform: NodeJS.Platform): Proc[] {
  return out.split(/\r?\n/).flatMap((l): Proc[] => {
    const m = platform === "win32" ? l.match(/^(\d+)\t(\d+)\t(\S*)\t(.*)$/) : l.match(/^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.*)$/)
    if (!m) return []
    const [, pid, parent, at = "", line = ""] = m
    const born = platform === "win32" ? at : new Date(at).toISOString()
    return [{ pid: Number(pid), parent: Number(parent), born, line }]
  })
}

// 流している間に look を何度か呼び、途中の親が先に終わっても、子を見失わないようにする
export class Watched {
  private seen: Proc[] = []
  constructor(private readonly dir: string) {}

  look(): Proc[] {
    const now = ours(list(), process.pid, this.dir, this.seen)
    this.seen = [...this.seen.filter(s => !now.some(p => same(p, s))), ...now]
    return now
  }

  // except は、あとで自分で止める物（試しの常駐）。止めきれなければ、残った物を挙げて投げる
  async stop(except: number[]): Promise<void> {
    for (let i = 0; i < 5; i++) {
      const left = this.look().filter(p => !except.includes(p.pid))
      if (left.length === 0) return
      for (const p of left) {
        try {
          process.kill(p.pid, i < 2 ? "SIGTERM" : "SIGKILL")
        } catch {
          // もう終わっている
        }
      }
      await Bun.sleep(1000)
    }
    const left = this.look().filter(p => !except.includes(p.pid))
    if (left.length > 0) throw new Error(`止めきれない物が残った:\n${left.map(p => `${p.pid} ${p.line.slice(0, 200)}`).join("\n")}`)
  }
}
