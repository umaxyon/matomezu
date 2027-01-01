// 場合 1 つを流す（scripts/settings-watch.ts が、外に出られないネットワークと、作業フォルダのほかは読むだけのファイルの中で起こす）
//   bun scripts/settings-watch/inside.ts <作業フォルダ> <場合の番号>
// 初めの行に使った道具の版を出す。利用者のファイルが変われば 10、変わらなくても、入れる・更新する・取り外すが場合のとおりに進まなければ（調べた事にならない）ほかの 0 でない番号で終わる
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { CASES, NEW, OLD } from "./cases"
import { CHANGED_EXIT, changesOf, readFiles, shownChange, withoutMatomezu } from "./files"
import { type Published, serveRegistry } from "./registry"

const [work, index] = [process.argv[2] as string, Number(process.argv[3])]
const c = CASES[index]
if (c === undefined) throw new Error(`no case ${index}`)
const { tool } = c
const at = join(work, "cases", String(index))
const home = join(at, "home")
const cwd = join(at, "cwd")
mkdirSync(cwd, { recursive: true })

const pnpmHome = join(home, ".local/share/pnpm")
const env = {
  HOME: home,
  TMPDIR: "/tmp",
  LANG: "C",
  PNPM_HOME: pnpmHome,
  npm_config_prefix: join(home, ".npm-global"),
  PATH: [
    pnpmHome,
    join(pnpmHome, "bin"),
    join(home, ".npm-global/bin"),
    join(home, ".bun/bin"),
    join(work, "tools", tool.spec, "node_modules/.bin"),
    dirname(process.env.SETTINGS_WATCH_NODE as string),
    "/usr/bin",
    "/bin",
  ].join(":"),
}
mkdirSync(join(pnpmHome, "bin"), { recursive: true })
const write = (settings: Record<string, string>) => {
  for (const [path, text] of Object.entries(settings)) {
    mkdirSync(dirname(join(home, path)), { recursive: true })
    writeFileSync(join(home, path), text)
  }
}
write(c.settings)

const run = async (cmd: string[]) => {
  const p = Bun.spawn(cmd, { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 60_000 })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  return { code, out: out.trim(), all: `$ ${cmd.join(" ")}\n${out}${err}(exit ${code})` }
}
const must = async (cmd: string[]) => {
  const r = await run(cmd)
  if (r.code !== 0) throw new Error(r.all)
  return r
}

const published = JSON.parse(readFileSync(join(work, "packages", "published.json"), "utf8")) as Published[]
const waiting = published.filter(p => p.ageMinutes < 24 * 60)
const released = published.filter(p => !waiting.includes(p))
const registry = serveRegistry(join(work, "packages"), released)
const problems: string[] = []
let changed = false
try {
  console.log(`${tool.name} is ${(await must([tool.name.split(" ")[0] as string, "--version"])).out}`)
  // ほかの物がもう入っている人の環境から始める
  await must(tool.add("other"))
  const skip = (path: string) => tool.own.some(own => own.test(path)) || /matomezu/.test(path)
  const files = () => {
    const found = readFiles(home, skip)
    const list = tool.list === undefined ? undefined : found.get(tool.list)
    return list === undefined ? found : found.set(tool.list as string, withoutMatomezu(list))
  }
  let start = files()
  const compare = (when: string, ran: string) => {
    const changes = changesOf(start, files())
    if (changes.length === 0) return
    changed = true
    problems.push(`${when}:\n${changes.map(shownChange).join("\n")}\n${ran}`)
  }
  const version = async (want: string, ran: string) => {
    const { out, all } = await must(["matomezu", "version"])
    if (out !== want) problems.push(`matomezu is ${out}, not ${want}\n${ran}\n${all}`)
  }

  const added = await must(tool.add("matomezu"))
  compare("after installing", added.all)
  await version(OLD, added.all)
  if (c.later) {
    write(c.later)
    start = files()
  }
  released.push(...waiting)
  const updated = await run(["matomezu", "update", ...(c.noWait ? ["--no-wait"] : [])])
  compare("after matomezu update", updated.all)
  await version(c.updates ? NEW : OLD, updated.all)
  // 更新しない場合は、道具が待ち時間のために断ったのでなければ、試した事にならない。matomezu の出す行（流したコマンドなど）に当たらないよう、道具の断りの文だけを見る
  const refused = /(does|do) not meet the minimumReleaseAge|blocked by minimum-release-age|with a date before/
  const waited = updated.code !== 0 && refused.test(updated.all)
  if (c.updates ? updated.code !== 0 : !waited)
    problems.push(`matomezu update did not end as this case expects\n${updated.all}`)
  const parts = await must(["matomezu", "plugin", "remove"])
  compare("after removing matomezu", `${parts.all}\n${(await must(tool.remove("matomezu"))).all}`)
} catch (e) {
  problems.push(e instanceof Error ? e.message : String(e))
} finally {
  await registry.stop(true)
}
if (problems.length > 0) {
  console.log(problems.join("\n\n"))
  process.exit(changed ? CHANGED_EXIT : 2)
}
