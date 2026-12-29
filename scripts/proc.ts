// Linux（WSL）の /proc からプロセスを読む部品。読めない（終えた・権限が無い・/proc の無い macOS）ときは undefined か空を返す。
// 負荷の測り（queue-load.ts）は、測る物が違うので自分で読む
import { readdirSync, readFileSync, readlinkSync, statSync } from "node:fs"
import { resolve } from "node:path"

// /proc/<pid>/<file> の中身
export function procFile(pid: number, file: string): string | undefined {
  try {
    return readFileSync(`/proc/${pid}/${file}`, "utf8")
  } catch {
    return undefined
  }
}

// 今あるプロセスの pid
export function procPids(): number[] {
  try {
    return readdirSync("/proc").flatMap(d => (/^\d+$/.test(d) ? [Number(d)] : []))
  } catch {
    return []
  }
}

// /proc/<pid>/stat のプログラムの名前 comm と親の pid（comm は括弧の中で、空白を含みうる）
export function statOf(pid: number): { comm: string; ppid: number } | undefined {
  const stat = procFile(pid, "stat")
  if (stat === undefined) return undefined
  const close = stat.lastIndexOf(")")
  return { comm: stat.slice(stat.indexOf("(") + 1, close), ppid: Number(stat.slice(close + 2).split(" ")[1]) }
}

// /proc/<pid>/cmdline の中身を、引数の並びにする
export function splitCmdline(cmdline: string): string[] {
  const argv = cmdline.split("\0")
  return argv.at(-1) === "" ? argv.slice(0, -1) : argv
}

// プロセスの引数の並び
export function argvOf(pid: number): string[] | undefined {
  const cmdline = procFile(pid, "cmdline")
  return cmdline === undefined ? undefined : splitCmdline(cmdline)
}

// プロセスの作業フォルダ
export function cwdOf(pid: number): string | undefined {
  try {
    return readlinkSync(`/proc/${pid}/cwd`)
  } catch {
    return undefined
  }
}

// プロセスが動かしている実行ファイルの道（起動のあとに消されていれば、末尾に " (deleted)" が付く）
export function exeOf(pid: number): string | undefined {
  try {
    return readlinkSync(`/proc/${pid}/exe`)
  } catch {
    return undefined
  }
}

// /proc/<pid>/environ の中身 environ から、環境変数 name の値（無ければ undefined）
export function envIn(environ: string, name: string): string | undefined {
  return environ
    .split("\0")
    .find(e => e.startsWith(`${name}=`))
    ?.slice(name.length + 1)
}

// プロセスの環境変数 name の値
export function envOf(pid: number, name: string): string | undefined {
  const environ = procFile(pid, "environ")
  return environ === undefined ? undefined : envIn(environ, name)
}

// プロセスが動かしている実行ファイルが、今 file に置かれている物か（起動のあとに file が置き換えられていれば false）
export function runs(pid: number, file: string): boolean {
  try {
    const exe = statSync(`/proc/${pid}/exe`)
    const placed = statSync(file)
    return exe.dev === placed.dev && exe.ino === placed.ino
  } catch {
    return false
  }
}

// 動いている常駐。home は保管庫（MATOMEZU_HOME を、常駐の作業フォルダから絶対パスにした物）
type Resident = { pid: number; argv: string[]; cwd: string; home: string }

// pid が常駐として持つ物（MATOMEZU_HOME の分からない物は undefined）
export function residentOf(pid: number): Resident | undefined {
  const argv = argvOf(pid)
  const cwd = cwdOf(pid)
  const home = envOf(pid, "MATOMEZU_HOME")
  return argv && cwd && home ? { pid, argv, cwd, home: resolve(cwd, home) } : undefined
}
