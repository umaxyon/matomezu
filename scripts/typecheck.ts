// 型の確かめ（package.json の typecheck）。-p で渡された tsconfig ごとの tsc --noEmit を、同時にいくつか流す。
// どれかが落ちれば、落ちた物の出力を並べて 1 で終わる
//   bun scripts/typecheck.ts -p <tsconfig かそのフォルダ>...
// 渡す tsconfig は package.json の typecheck に -p で書く（根の tsconfig が外すフォルダの tsconfig がそこに在るかを、テストが -p から読んで見張る）
import { spawn } from "node:child_process"
import { availableParallelism, constants } from "node:os"
import { join } from "node:path"

const ROOT = join(import.meta.dir, "..")

export function projectsFrom(argv: string[]): string[] {
  const projects: string[] = []
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] !== "-p") throw new Error(`-p <tsconfig> の並びでない: ${argv[i]}`)
    const p = argv[++i]
    if (!p) throw new Error("-p のあとに tsconfig が無い")
    projects.push(p)
  }
  return projects
}

type Checked = { project: string; code: number; out: string }

function check(project: string): Promise<Checked> {
  return new Promise(res => {
    // bun x で起こす（node_modules/.bin の下は OS で名前が違う）。
    // ネイティブ版の tsc（7）は既定で 1 本が多くのスレッドを使う。何本も並べるとスレッドが取り合い、16 コアで、全部の確かめが
    // 64 秒・CPU 13 コア分だった。--singleThreaded で 1 本 1 コアにすると、47 秒・6 コア分（CPU の合計は 3 分の 1）になる（M-0334）
    const child = spawn(process.execPath, ["x", "tsc", "--noEmit", "--singleThreaded", "-p", project], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    })
    let out = ""
    child.stdout.on("data", d => (out += d))
    child.stderr.on("data", d => (out += d))
    child.on("error", err => res({ project, code: 1, out: String(err) }))
    // シグナルで止められた tsc（メモリの枠で止められたなど）は出力が無いので、止められたことを書き、128 + シグナルの番号を返す
    // （テスターと merge-request.ts が、落ちでなく止められたと見分ける）
    child.on("close", (code, signal) =>
      res(
        signal
          ? {
              project,
              code: 128 + (constants.signals[signal] ?? 0),
              out: `${out}tsc がシグナル ${signal} で止められた\n`,
            }
          : { project, code: code ?? 1, out },
      ),
    )
  })
}

// 同時に流す数は、tsc 1 つが 1 コアと 1〜2GB を使うので、コアの半分まで
export async function checkAll(projects: string[], width = Math.max(1, Math.floor(availableParallelism() / 2))) {
  const results: Checked[] = []
  const queue = [...projects]
  const worker = async () => {
    for (let project = queue.shift(); project !== undefined; project = queue.shift()) results.push(await check(project))
  }
  await Promise.all(Array.from({ length: Math.min(width, projects.length) }, worker))
  return projects.flatMap(p => results.filter(r => r.project === p))
}

if (import.meta.main) {
  const projects = projectsFrom(process.argv.slice(2))
  const failed = (await checkAll(projects)).filter(r => r.code !== 0)
  for (const f of failed) process.stdout.write(`tsc -p ${f.project}\n${f.out}\n`)
  // 止められた tsc があれば、そのコード（128 を超える）で終わる
  process.exitCode = failed.length === 0 ? 0 : Math.max(1, ...failed.map(f => (f.code > 128 ? f.code : 1)))
}
