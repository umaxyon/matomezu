// 配布物を、起動も展開もせずに開き、目当てのファイルの中身を順に流す。
// 目当てのファイルが 1 つでも無ければ Unreadable を投げる（配布の形が変わったのを、名前が消えたのと間違えない）
import { spawn } from "node:child_process"
import { createReadStream, openSync, readSync, closeSync, statSync } from "node:fs"
import type { Search } from "./search"

export class Unreadable extends Error {}

export type Opener = (file: string, search: Search) => Promise<void>

const SEVEN = process.env.EVAL_7ZZ ?? "7zz"

// コマンドの標準出力（目当ての what）を search に流す。流れなければ目当てが無く、道具が誤りで終われば中身が途中で切れている
function pipe(what: string, cmd: string[], search: Search): Promise<void> {
  return new Promise((done, fail) => {
    const before = search.bytes
    const child = spawn(cmd[0]!, cmd.slice(1), { stdio: ["ignore", "pipe", "ignore"] })
    child.on("error", fail)
    child.stdout!.on("data", (d: Buffer) => search.push(d))
    child.on("close", code => {
      search.cut()
      if (search.bytes === before) fail(new Unreadable(`配布物の中に ${what} が見つからない`))
      else if (code !== 0) fail(new Unreadable(`${what} を終わりまで読めない（${cmd[0]} が ${code} で終わった）`))
      else done()
    })
  })
}

async function each(patterns: string[], one: (pattern: string) => Promise<void>): Promise<void> {
  for (const p of patterns) await one(p)
}

// 実行ファイルそのもの
export const plain: Opener = async (file, search) => {
  for await (const chunk of createReadStream(file)) search.push(chunk as Buffer)
  search.cut()
}

// 1 つのファイルを zstd で縮めた物
export const zst: Opener = (file, search) => pipe("zstd の中身", ["zstd", "-dcq", file], search)

export const tgz =
  (...patterns: string[]): Opener =>
  (file, search) =>
    each(patterns, p => pipe(p, ["tar", "-xzOf", file, "--wildcards", p], search))

// zip・nupkg・dmg。patterns はファイルの名前（フォルダを問わず探す）
export const seven =
  (...patterns: string[]): Opener =>
  (file, search) =>
    each(patterns, p => pipe(p, [SEVEN, "e", "-so", "-bd", "-y", file, `-ir!${p}`], search))

// tar だけでなく、前の段の誤りも拾う
const DEB = 'set -o pipefail; dpkg-deb --fsys-tarfile "$1" | tar -xOf - --wildcards "$2"'

export const deb =
  (...patterns: string[]): Opener =>
  (file, search) =>
    each(patterns, p => pipe(p, ["bash", "-c", DEB, "bash", file, p], search))

// インストーラの中の書庫 inner を取り出してから開く
export const nested =
  (inner: string, ...patterns: string[]): Opener =>
  async (file, search) => {
    const out = `${file}.inner`
    const made = Bun.spawn([SEVEN, "e", "-so", "-bd", "-y", file, `-ir!${inner}`], { stdout: Bun.file(out), stderr: "ignore" })
    if ((await made.exited) !== 0 || statSync(out).size === 0) throw new Unreadable(`インストーラの中に ${inner} が見つからない`)
    await seven(...patterns)(out, search)
  }

const ZSTD = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
const FRAMES = 200

// 実行ファイルに zstd の tar を埋めたインストーラ。印を頭から順に試し、目当てが全部入った tar を開く
export const embedded =
  (...patterns: string[]): Opener =>
  async (file, search) => {
    const bytes = Buffer.from(await Bun.file(file).arrayBuffer())
    const out = `${file}.tar`
    let at = -1
    for (let i = 0; i < FRAMES; i++) {
      at = bytes.indexOf(ZSTD, at + 1)
      if (at < 0) break
      // 続きにほかの物が付いているので、終わりの誤りは見ない
      await Bun.spawn(["zstd", "-dcq", "--long=31"], { stdin: bytes.subarray(at), stdout: Bun.file(out), stderr: "ignore" }).exited
      if (!isTar(out)) continue
      return each(patterns, p => pipe(p, ["tar", "-xOf", out, "--wildcards", p], search))
    }
    throw new Unreadable("インストーラの中に zstd の tar が見つからない")
  }

function isTar(file: string): boolean {
  const head = Buffer.alloc(262)
  const fd = openSync(file, "r")
  try {
    return readSync(fd, head, 0, 262, 0) === 262 && head.toString("latin1", 257, 262) === "ustar"
  } finally {
    closeSync(fd)
  }
}
