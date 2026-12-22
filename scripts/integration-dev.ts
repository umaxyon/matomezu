// integration の常駐: マージ用ブランチ integration の先頭を、開発の常駐（scripts/dev.ts）で 5301 に立てる。ユーザーが見た目を確かめる所（main へ進める条件ではない）。
// main の隣の専用の worktree（matomezu-integration、detached）を作り、refs/heads/integration が動けば checkout --detach で付いていく（作り直しは dev.ts が HEAD の動きで行う）。
// テスターと merge-request.ts の確かめは、この worktree に触らない。
// ブックは main の .dev-home（5300 の実ブック）の写し。data.db を読み取りだけで開いて写し、追加プラグイン（plugins/）も写す。5300 には書かない。
// ホストの鍵・ポート・証明書・画面 cookie の鍵は写さない（鍵を写すと、ペアリングしたホストから同じホストが 2 つに見える）。写すのは、data.db が無いときと --refresh のときだけ
// （5301 で確かめのために触った物を消さない。画面 cookie の鍵は残るので、ブラウザは開き直さなくてよい）。
// 常駐・画面の watch・作り直しの go build はみな、メモリのテストの枠（scripts/mem-cap.ts）の中で動く（作り直しを入れて 1GB ほど）。
// ホストの入口と LAN の画面は開かない（MATOMEZU_LOOPBACK_ONLY）ので、ホストとペアリングの設定・ペアリングしたホストのワークルームは 5301 では確かめられない。
//   bun scripts/integration-dev.ts              5301 を立てる（止めるまで動く。止めるのは Ctrl-C）
//   bun scripts/integration-dev.ts --refresh    ブックを 5300 から写し直してから立てる（5301 が立っていれば断る）
//   bun scripts/integration-dev.ts --has <コミット>  そのコミットが 5301 に入ったか
// integration で DB の版を上げるコミットが外されたあとは、写しが先の版のまま開けないことがある。そのときは --refresh で立て直す
import { Database } from "bun:sqlite"
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { envPerFolder } from "./bun-env"
import { DEV_HEAD } from "./dev-follow"
import { commonDir, git } from "./git-main"
import { inSlice } from "./mem-cap"

const PORT = 5301
const BRANCH = "integration"
// main の worktree の隣に置く、integration の常駐の worktree の名前
const WORKTREE = "matomezu-integration"
const DATA = "data.db"
const PLUGINS = "plugins"

const say = (line: string) => console.log(`[integration] ${line}`)

// copyBook は、保管庫フォルダ from のブック（data.db と plugins/）を、保管庫フォルダ to に写す。from には書かない。
// data.db は、常駐が書いている最中でも崩れないよう、読み取りだけで開いて VACUUM INTO で一時ファイルに写し、置き換える。
// to に残った前の写しの -wal・-shm は消す（新しい写しに前の WAL が当たると壊れる）
export function copyBook(from: string, to: string): void {
  if (resolve(from) === resolve(to)) throw new Error(`写す元と写す先が同じ（${from}）`)
  const src = join(from, DATA)
  if (!existsSync(src)) throw new Error(`写す元に ${DATA} が無い（${from}）`)
  mkdirSync(to, { recursive: true })
  const tmp = join(to, `${DATA}.copying`)
  rmSync(tmp, { force: true })
  const db = new Database(src, { readonly: true })
  try {
    db.query("VACUUM INTO ?").run(tmp)
  } finally {
    db.close()
  }
  for (const f of [DATA, `${DATA}-wal`, `${DATA}-shm`]) rmSync(join(to, f), { force: true })
  renameSync(tmp, join(to, DATA))
  rmSync(join(to, PLUGINS), { recursive: true, force: true })
  if (existsSync(join(from, PLUGINS))) cpSync(join(from, PLUGINS), join(to, PLUGINS), { recursive: true })
}

// Has は、頼まれたコミットが 5301 に入ったかの答え: in は入った、not-yet はまだ（integration に着いていないか、作り直し中）、down は 5301 が立っていない
type Has = "in" | "not-yet" | "down"

// hasOf は、5301 が立っているか up と、作り直しが通った HEAD built（無ければ空）と、頼まれたコミットがその祖先か contains（built が空なら呼ばない）から、答えを決める
export function hasOf(up: boolean, built: string, contains: (built: string) => boolean): Has {
  if (!up) return "down"
  return built !== "" && contains(built) ? "in" : "not-yet"
}

// hasLine は、答えの文
function hasLine(has: Has, url: string, home: string): string {
  if (has === "down") return `5301 が立っていない。bun scripts/integration-dev.ts で立てる`
  if (has === "not-yet") return `まだ 5301 に入っていない（integration に着いていないか、作り直し中）`
  return `5301 に入っている: ${url}（画面は数秒遅れて作り直されるので、読み直して見る。初めてのブラウザは MATOMEZU_HOME=${home} ${join(home, "matomezu")} open で開く）`
}

// serverOf は、保管庫フォルダ home に立っている常駐の URL（立っていなければ空）
function serverOf(home: string): string {
  try {
    const s = JSON.parse(readFileSync(join(home, "server.json"), "utf8")) as { url: string; pid: number }
    process.kill(s.pid, 0)
    return s.url
  } catch {
    return ""
  }
}

const readHead = (home: string) => {
  try {
    return readFileSync(join(home, DEV_HEAD), "utf8").trim()
  } catch {
    return ""
  }
}

const isAncestor = (dir: string, a: string, b: string) =>
  Bun.spawnSync(["git", "merge-base", "--is-ancestor", a, b], { cwd: dir }).exitCode === 0

if (import.meta.main) {
  const args = process.argv.slice(2)
  const common = commonDir(process.cwd())
  const main = dirname(common)
  const worktree = join(dirname(main), WORKTREE)
  const home = join(worktree, ".dev-home")
  const tip = () => {
    try {
      return git(main, "rev-parse", "--verify", `refs/heads/${BRANCH}`)
    } catch {
      return ""
    }
  }

  if (args[0] === "--has") {
    const asked = args[1]
    if (!asked) {
      console.error("bun scripts/integration-dev.ts --has <コミット>")
      process.exit(2)
    }
    const url = serverOf(home)
    const has = hasOf(url !== "", readHead(home), built => isAncestor(worktree, asked, built))
    console.log(hasLine(has, url, home))
    process.exit(has === "in" ? 0 : 1)
  }
  if (args.length > 0 && !(args.length === 1 && args[0] === "--refresh")) {
    console.error("bun scripts/integration-dev.ts [--refresh | --has <コミット>]")
    process.exit(2)
  }

  if (tip() === "") {
    console.error(`ブランチ ${BRANCH} が無い`)
    process.exit(1)
  }
  if (!existsSync(worktree)) {
    say(`worktree ${worktree} を作る`)
    git(main, "worktree", "add", "--detach", worktree, BRANCH)
  }
  if (serverOf(home) !== "") {
    console.error(`5301 の常駐がもう立っている（${home}）。写し直すなら止めてから打つ`)
    process.exit(1)
  }
  if (args[0] === "--refresh" || !existsSync(join(home, DATA))) {
    say(`ブックを ${join(main, ".dev-home")} から写す`)
    copyBook(join(main, ".dev-home"), home)
  }
  if (!existsSync(join(worktree, "node_modules"))) {
    if (
      (await Bun.spawn(["bun", "install", "--frozen-lockfile"], {
        cwd: worktree,
        env: envPerFolder(),
        stdout: "inherit",
        stderr: "inherit",
      }).exited) !== 0
    )
      process.exit(1)
  }

  // integration の先頭に付いていく（dev.ts が HEAD の動きを見て作り直す）
  const follow = () => {
    const now = tip()
    if (now === "" || now === git(worktree, "rev-parse", "HEAD")) return
    try {
      git(worktree, "checkout", "--detach", now)
      say(`${BRANCH} の先頭 ${now.slice(0, 9)} に付いていく`)
    } catch (e) {
      say(`${BRANCH} の先頭に移れなかった（${e instanceof Error ? e.message : String(e)}）`)
    }
  }
  follow()
  setInterval(follow, 3000)

  const dev = Bun.spawn(inSlice(["bun", "scripts/dev.ts", "--port", String(PORT)], "tests"), {
    cwd: worktree,
    env: { ...envPerFolder(), MATOMEZU_LOOPBACK_ONLY: "1" },
    stdout: "inherit",
    stderr: "inherit",
  })
  // 止められたら dev.ts も止める（dev.ts が常駐と画面の watch を止める）
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => dev.kill(sig))
  process.exit(await dev.exited)
}
