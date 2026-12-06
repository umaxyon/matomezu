// Claude Code の PreToolUse フック（matcher Bash）。Bash でファイルを大きく読み出すのと、バイナリのファイルを読むのを断る
//   .claude/settings.json の hooks から bun "$CLAUDE_PROJECT_DIR/scripts/read-guard.ts" で呼ばれ、標準入力のフックの入力（JSON）を読む
//   読み出しのコマンド（READERS）が出すバイト数を、ファイルの中身から数える。cat・bat・less はファイルの大きさ、nl と cat -n は行番号の分を足す。
//     sed -n は範囲（N,Mp・Np・N,$p を ; や -e で並べた物）の行、head・tail は -n の行か -c のバイト。
//     && ; || と改行でつないだ部分の合計が READ_OUTPUT_LIMIT_BYTES を超えたら断る。cd の行き先と先頭の ~/ は追う
//   バイナリ（先頭 BINARY_SNIFF_BYTES に NUL がある）を読み出しのコマンドに渡したら、パイプの先があっても断る。
//     head -c・tail -c で READ_OUTPUT_LIMIT_BYTES 以内を読む物は通す
//   断るときは permissionDecision "deny" と理由を返す。理由に上限の値は書かない（上限ぎりぎりに分けて読み直さないように）
//   数えない物: パイプの先がある物（バイナリを除く）、書き込みやリダイレクト（> <。2>&1 と 2>/dev/null は除く）を含む部分、
//     UNCOUNTED_EXTENSIONS のファイル、awk など READERS に無いコマンド
//   どのファイルか・何行かを決められないとき（変数・グロブ・行き先の分からない cd・無いファイル・知らない引数や sed の式）と、
//     ヒアドキュメントを含むコマンドと、入力の JSON が読めないときは、その部分を数えずに通す
import { closeSync, openSync, readSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { extname, isAbsolute, join, resolve } from "node:path"

export const READ_OUTPUT_LIMIT_BYTES = 8 * 1024
export const BINARY_SNIFF_BYTES = 4 * 1024
export const UNCOUNTED_EXTENSIONS = new Set([".md"])
const READERS = new Set(["cat", "bat", "less", "nl", "sed", "head", "tail"])
// ファイルの中身はここまで読んで数える。これより先の行は数えない
const PEEK_LIMIT_BYTES = 32 * 1024 * 1024
// nl と cat -n が 1 行に足す行番号（6 桁とタブ）
const LINE_NUMBER_BYTES = 7

// ファイルの大きさと中身（先頭 PEEK_LIMIT_BYTES まで）。ファイルが無いときは undefined
export type FileView = { size: number; bytes: Uint8Array }
export type OpenFile = (path: string) => FileView | undefined

export const openOnDisk: OpenFile = path => {
  try {
    const s = statSync(path)
    if (!s.isFile()) return undefined
    const bytes = new Uint8Array(Math.min(s.size, PEEK_LIMIT_BYTES))
    const fd = openSync(path, "r")
    try {
      readSync(fd, bytes, 0, bytes.length, 0)
    } finally {
      closeSync(fd)
    }
    return { size: s.size, bytes }
  } catch {
    return undefined
  }
}

// 引用符を外して語に分ける。引用符が閉じていなければ undefined
function words(text: string): string[] | undefined {
  const out: string[] = []
  let cur = ""
  let quote: string | undefined
  let has = false
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = undefined
      else cur += ch
    } else if (ch === "'" || ch === '"') {
      quote = ch
      has = true
    } else if (/\s/.test(ch)) {
      if (has || cur) out.push(cur)
      cur = ""
      has = false
    } else {
      cur += ch
      has = true
    }
  }
  if (quote) return undefined
  if (has || cur) out.push(cur)
  return out
}

const UNRESOLVED = /[$`*?[\]{}~]/

// 先頭の ~/ を home に開く
function expandHome(path: string, home: string): string {
  return path === "~" ? home : path.startsWith("~/") ? join(home, path.slice(2)) : path
}

// && || ; と改行で部分に、| で段に分ける。引用符の中では分けない
function parts(command: string): string[][] {
  const out: string[][] = []
  let stages: string[] = []
  let cur = ""
  let quote: string | undefined
  const endPart = () => {
    stages.push(cur)
    out.push(stages)
    stages = []
    cur = ""
  }
  for (let i = 0; i < command.length; i++) {
    const ch = command[i] as string
    const two = command.slice(i, i + 2)
    if (quote) {
      if (ch === quote) quote = undefined
      cur += ch
    } else if (ch === "'" || ch === '"') {
      quote = ch
      cur += ch
    } else if (two === "&&" || two === "||") {
      endPart()
      i++
    } else if (ch === ";" || ch === "\n") {
      endPart()
    } else if (ch === "|") {
      stages.push(cur)
      cur = ""
    } else {
      cur += ch
    }
  }
  endPart()
  return out
}

function isBinary(f: FileView): boolean {
  return f.bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)
}

// 各行の先頭の位置と、最後の行の終わり（中身の長さ）
function lineStarts(bytes: Uint8Array): number[] {
  const starts = bytes.length === 0 ? [] : [0]
  for (let i = 0; i < bytes.length; i++) if (bytes[i] === 10 && i + 1 < bytes.length) starts.push(i + 1)
  return starts
}

// 1 から数えた from 行目から to 行目まで（両端を含む）のバイト数
function bytesOfLines(bytes: Uint8Array, starts: number[], from: number, to: number): number {
  const a = Math.max(from, 1)
  const b = Math.min(to, starts.length)
  if (a > b) return 0
  const end = b < starts.length ? (starts[b] as number) : bytes.length
  return end - (starts[a - 1] as number)
}

function concat(files: FileView[]): Uint8Array {
  const out = new Uint8Array(files.reduce((n, f) => n + f.bytes.length, 0))
  let at = 0
  for (const f of files) {
    out.set(f.bytes, at)
    at += f.bytes.length
  }
  return out
}

const COUNT = /^\d+$/

// sed -n の式を範囲に分ける。範囲だけでない式は undefined
function sedRanges(scripts: string[]): Array<[number, number | "$"]> | undefined {
  const out: Array<[number, number | "$"]> = []
  for (const cmd of scripts.flatMap(s => s.split(/[;\n]/)).map(s => s.trim())) {
    if (cmd === "") continue
    const m = /^(\d+|\$)(?:,(\d+|\$))?p$/.exec(cmd)
    if (!m) return undefined
    const from = m[1] === "$" ? Number.MAX_SAFE_INTEGER : Number(m[1])
    const to = m[2] === undefined ? from : m[2] === "$" ? "$" : Number(m[2])
    out.push([from, to])
  }
  return out
}

// 読み出しのコマンドの引数を、オプションとファイルに分ける
type Parsed = { files: string[]; opts: Map<string, string>; scripts: string[] }

// head・tail は -n 20・-n20・-20 を n に、-c 100 を c に。sed は -n と -e の式。cat などは -n を number に、ほかのオプションは見ない。
// head・tail・sed に知らないオプションがあれば undefined
function parseArgs(cmd: string, args: string[]): Parsed | undefined {
  const files: string[] = []
  const opts = new Map<string, string>()
  const scripts: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string
    if (!a.startsWith("-") || a === "-") {
      files.push(a)
      continue
    }
    if (cmd === "head" || cmd === "tail") {
      const short = /^-(\d+)$/.exec(a)
      if (short) opts.set("n", short[1] as string)
      else if (/^-[nc]$/.test(a) && i + 1 < args.length) opts.set(a.slice(1), args[++i] as string)
      else if (/^-[nc]./.test(a)) opts.set(a.slice(1, 2), a.slice(2))
      else return undefined
    } else if (cmd === "sed") {
      if (a === "-n") opts.set("n", "")
      else if (a === "-e" && i + 1 < args.length) scripts.push(args[++i] as string)
      else return undefined
    } else if (a === "-n" || a === "--number") {
      opts.set("number", "")
    }
  }
  // sed の -e が無いときは、最初の引数が式
  if (cmd === "sed" && scripts.length === 0 && files.length > 0) scripts.push(files.shift() as string)
  return { files, opts, scripts }
}

// 1 つの読み出しのコマンドが出すバイト数。決められないときは undefined
function outputBytes(cmd: string, p: Parsed, files: FileView[]): number | undefined {
  const size = files.reduce((n, f) => n + f.size, 0)
  if (cmd === "cat" || cmd === "bat" || cmd === "less" || cmd === "nl") {
    const numbered = cmd === "nl" || p.opts.has("number")
    return size + (numbered ? files.reduce((n, f) => n + lineStarts(f.bytes).length, 0) * LINE_NUMBER_BYTES : 0)
  }
  if (cmd === "sed") {
    if (!p.opts.has("n")) return undefined
    const ranges = sedRanges(p.scripts)
    if (ranges === undefined) return undefined
    const bytes = concat(files)
    const starts = lineStarts(bytes)
    return ranges.reduce(
      (n, [from, to]) =>
        n +
        bytesOfLines(
          bytes,
          starts,
          from === Number.MAX_SAFE_INTEGER ? starts.length : from,
          to === "$" ? starts.length : to,
        ),
      0,
    )
  }
  const c = p.opts.get("c")
  if (c !== undefined) return COUNT.test(c) ? files.reduce((n, f) => n + Math.min(Number(c), f.size), 0) : undefined
  const raw = p.opts.get("n") ?? "10"
  let total = 0
  for (const f of files) {
    const starts = lineStarts(f.bytes)
    if (cmd === "head" && COUNT.test(raw)) total += bytesOfLines(f.bytes, starts, 1, Number(raw))
    else if (cmd === "tail" && COUNT.test(raw))
      total += bytesOfLines(f.bytes, starts, starts.length - Number(raw) + 1, starts.length)
    else if (cmd === "tail" && /^\+\d+$/.test(raw))
      total += bytesOfLines(f.bytes, starts, Number(raw.slice(1)), starts.length)
    else return undefined
  }
  return total
}

const HARMLESS_REDIRECTS = /\d*>&\d+|2>\s*\/dev\/null/g

// 断る理由。断らないときは undefined
export function decide(command: string, cwd: string, open: OpenFile, home: string = homedir()): string | undefined {
  if (command.includes("<<")) return undefined
  let dir: string | undefined = cwd
  let total = 0
  for (const stages of parts(command.replace(HARMLESS_REDIRECTS, ""))) {
    const w = words(stages[0] ?? "")
    if (!w || w.length === 0) continue
    const cmd = w[0] as string
    if (cmd === "cd") {
      const to = w[1] === undefined ? undefined : expandHome(w[1], home)
      dir = to === undefined || UNRESOLVED.test(to) || dir === undefined ? undefined : resolve(dir, to)
      continue
    }
    if (!READERS.has(cmd) || /[<>]/.test(stages.join("|"))) continue
    const parsed = parseArgs(cmd, w.slice(1))
    if (parsed === undefined) continue
    const names = parsed.files.map(n => expandHome(n, home))
    if (names.length === 0 || names.some(n => n === "-" || UNRESOLVED.test(n) || (!isAbsolute(n) && dir === undefined)))
      continue
    const files = names.map(n => open(isAbsolute(n) ? n : resolve(dir as string, n)))
    if (files.some(f => f === undefined)) continue
    const opened = files as FileView[]
    const binary = names.find((_, i) => isBinary(opened[i] as FileView))
    const counted = names.some(n => !UNCOUNTED_EXTENSIONS.has(extname(n)))
    const bytes = outputBytes(cmd, parsed, opened)
    if (binary !== undefined) {
      const smallBytes = (cmd === "head" || cmd === "tail") && parsed.opts.has("c") && bytes !== undefined
      if (!smallBytes || bytes > READ_OUTPUT_LIMIT_BYTES) {
        return `${binary} はバイナリ。file で種類を、xxd -l で先頭の要るバイトだけを見る`
      }
      continue
    }
    if (stages.length > 1 || !counted || bytes === undefined) continue
    total += bytes
  }
  if (total > READ_OUTPUT_LIMIT_BYTES) {
    return `この読み出しは ${Math.ceil(total / 1024)}KB を出す。出した物は会話に残り、毎回のリクエストで送られ続ける。grep -n で場所を探し、要る範囲だけ読む`
  }
  return undefined
}

// フックの入力（JSON の文字列）から、標準出力に書く物を作る。何も書かないときは undefined
export function hookOutput(input: string, open: OpenFile): string | undefined {
  let parsed: { tool_name?: unknown; tool_input?: { command?: unknown }; cwd?: unknown }
  try {
    parsed = JSON.parse(input)
  } catch {
    return undefined
  }
  const command = parsed.tool_input?.command
  if (parsed.tool_name !== "Bash" || typeof command !== "string" || typeof parsed.cwd !== "string") return undefined
  const reason = decide(command, parsed.cwd, open)
  if (reason === undefined) return undefined
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
  })
}

if (import.meta.main) {
  const out = hookOutput(await Bun.stdin.text(), openOnDisk)
  if (out !== undefined) process.stdout.write(out)
}
