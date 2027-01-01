// 平行作業の worktree のブランチの取り込みの頼みを並べる（main へ進めるのはテスター、scripts/tester.ts。テストの読まない md だけの頼みは、片付け役が main にも置く）。並べたらすぐ終わる
//   bun scripts/merge-request.ts --ticket <M-xxxx|none> [--done] [--workroom <ワークルーム>] [--host <ホスト>]
//   bun scripts/merge-request.ts --sync
//   --ticket: このブランチのチケット。チケットの無い頼みは none（落ちたら main_manager に宛てる）
//   --done: そのチケットの最後の頼み。テスターは、done の頼みが integration に入ればチケットをテスト中へ移す（完了にはしない）
//           （done でない頼みが入ってもチケットを動かさない）。--ticket none とは一緒に使えない
//   --workroom: 頼んだワークルーム。この worktree の Claude Code から流すなら割り出す（渡した値と食い違えば断る）
//   --host: ほかのホストのブランチを入れるとき、そのホストの名前（--workroom も渡す）
//   --sync: integration をこのブランチに取り込む。このブランチ（同じ名前）の頼みを戻した revert で、まだ戻し直していない物があれば、続けて戻し直す
// 進め方
//   1. 頼める状態か（refusal）と宛先（addresseeRefusal）を確かめる。integration が無ければ main から作る
//   2. 頼みを並べ（request-store.ts の place。同じ sha は 1 つにまとめ、まだ入れ始めていない同じブランチの古い頼みは置き換える）、
//      片付け役（merge-runner.ts）が動いていなければ起こして終わる。片付け役が下の integrate で入れ、結果を書く
//      （落ちたテストの直しを先に、ほかは古い順）。
//      結果はテスターが見張り（merge-results.ts）で読み、頼んだワークルームへ matomezu のメッセージで送る
// integrate（片付け役が流す）
//   1. 確かめのロック（precheckLock）を持ち、確かめの worktree（main の worktree の隣の matomezu-precheck）で、integration の先頭に
//      ブランチをマージする（第 1 の親が integration。メッセージの trailer に宛先）。ソースから作る engine.js は作り直して入れる
//   2. 差分がテストの読まない md だけでなければ、lint・typecheck と、差分に届く単体テスト（unit-select.ts）と、差分の Go のパッケージのテストを流す。
//      テスターが落としたと決めたテスト（tester-state.ts の knownFailures）の落ちと、integration の先頭にもある lint と typecheck の誤り
//      （ファイルと誤りの文で見分け、先頭の sha ごとに覚える）は数えず、「数えなかった物」に出す
//   3. 通れば integration を進め（その間に動いていれば 1 からやり直す）、origin へ push し、HISTORY に 1 行を足す
//   4. 差分がテストの読まない md だけなら、続けて差分だけを main にも置く（enterDirect）。置けなければ、ほかの頼みと同じに全部のテストのあとで main に入る
// 並べれば 0、頼めなければ 2 で終わる
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import {
  commonDir,
  fastForward,
  git,
  gitOk,
  isAncestor,
  isDirty,
  mainWorktree,
  type Pushed,
  pushMain,
  short,
  withLock,
  withMainLock,
} from "./git-main"
import {
  type Addressee,
  addresseeRefusal,
  advance,
  commitTree,
  directCommit,
  ensureIntegration,
  entriesBetween,
  GLOSSARY,
  INTEGRATION,
  INTEGRATION_REF,
  inMain,
  integrateMessage,
  isRequest,
  mergeTree,
  pushIntegration,
  refOf,
  revertsToRestore,
} from "./integration"
import { capped, inSlice } from "./mem-cap"
import {
  appendHistory,
  GENERATED,
  GO_MEM_GB,
  goTestCmd,
  LINT,
  queueDir,
  regenerateWith,
  runFull,
  stoppedOf,
  TYPECHECK,
  UNIT_CHECK_WORKERS,
  unitCmd,
  unreadByTests,
  unreadFailure,
} from "./merge-queue"
import { watchStopped } from "./merge-results"
import { cwdOf, statOf } from "./proc"
import {
  type Placed,
  place,
  type Queued,
  type ResultKind,
  requestId,
  resultsDir,
  runnerRunning,
  startRunner,
} from "./request-store"
import { transcriptOf, workroomOf } from "./sessions"
import { bunFailures, describe, type Failure, goFailures, lintFailures, typecheckFailures } from "./step-failures"
import { fixOfRed, knownFailures, knownKey, sameTicket, testerStopped } from "./tester-state"
import { selectUnitTests, TEST_ROOTS } from "./unit-select"

export type Situation = {
  branch: string | undefined
  changes: string
  inIntegration: boolean
  mainOnIntegration: boolean
  // integration に無いコミットのうち、作者かコミットした人のメールがリポジトリの user.email と違う物
  otherMail: string[]
  sha: string
}

// 頼めない理由。頼めるなら undefined
export function refusal(s: Situation): string | undefined {
  if (!s.branch) return "ブランチを checkout していない"
  if (s.branch === "main" || s.branch === INTEGRATION) return `${s.branch} 自身は頼めない`
  if (s.changes) return `未コミットの変更がある:\n${s.changes}`
  if (s.inIntegration) return "この sha は integration に入っている"
  if (!s.mainOnIntegration) return "main が integration の祖先でない。main_manager に知らせる"
  if (s.otherMail.length > 0)
    return `git の user.email と違うメールのコミットが ${s.otherMail.length} 個ある（${s.otherMail.slice(0, 3).map(short).join("・")}）。push せずに main_manager に知らせる`
  return undefined
}

export function otherMailCommits(dir: string, sha: string, tip: string): string[] {
  const own = git(dir, "config", "user.email")
  return git(dir, "log", "--format=%H %ae %ce", sha, `^${tip}`)
    .split("\n")
    .filter(Boolean)
    .map(l => l.split(" "))
    .filter(([, author, committer]) => author !== own || committer !== own)
    .map(([h = ""]) => h)
}

// 確かめのロック。確かめはセッションの枠で流すので、同時に流さない
export const precheckLock = (common: string) => join(common, "merge-request-precheck.lock")

// 頼みを流した Claude Code の会話から、参加しているワークルーム（親のプロセスを辿って claude を探す）
export function requesterWorkroom(pid = process.ppid): string | undefined {
  for (let p = pid, hops = 0; p > 1 && hops < 20; hops++) {
    const stat = statOf(p)
    if (!stat) return undefined
    if (stat.comm === "claude") {
      const cwd = cwdOf(p)
      const transcript = cwd === undefined ? undefined : transcriptOf(p, cwd)
      return transcript ? workroomOf(readFileSync(transcript, "utf8")) : undefined
    }
    p = stat.ppid
  }
  return undefined
}

export type Args = { sync: boolean; ticket?: string; workroom?: string; host?: string; done?: boolean }

export function parseArgs(argv: string[]): Args | string {
  const a: Args = { sync: false }
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i]
    if (v === "--sync") a.sync = true
    else if (v === "--ticket") a.ticket = argv[++i]
    else if (v === "--workroom") a.workroom = argv[++i]
    else if (v === "--host") a.host = argv[++i]
    else if (v === "--done") a.done = true
    else return `知らない引数 ${v}`
  }
  if (a.sync && (a.ticket || a.workroom || a.host || a.done)) return "--sync はほかの引数と一緒に使えない"
  if (a.host && !a.workroom) return "--host には --workroom も渡す"
  return a
}

export const USAGE = [
  "bun scripts/merge-request.ts --ticket <M-xxxx|none> [--done] [--workroom <ワークルーム>] [--host <ホスト>]",
  "bun scripts/merge-request.ts --sync",
].join("\n")

// 宛先を決める。derived はこの頼みを流した会話のワークルーム
export function addresseeFor(a: Args, branch: string, derived: string | undefined): Addressee | string {
  if (a.workroom && derived && !a.host && a.workroom !== derived)
    return `--workroom ${a.workroom} が、この会話のワークルーム ${derived} と違う`
  const addressee: Partial<Addressee> = {
    ticket: a.ticket,
    workroom: a.host ? a.workroom : (a.workroom ?? derived),
    branch,
    ...(a.host ? { host: a.host } : {}),
    ...(a.done ? { done: true as const } : {}),
  }
  return addresseeRefusal(addressee) ?? (addressee as Addressee)
}

// ---- 確かめ ----

// unrun は流しきれなかった理由（段か、integration の先頭の同じ確かめが止められた。merge-queue.ts の stoppedOf）。log は止められた方のログ。そのとき failures は空
export type Check = {
  ok: boolean
  failures: Failure[]
  skipped: Failure[]
  log: string
  unrun?: { step: string; why: string }
}

// 落ちのうち、テスターが落としたと決めた物（known）を数えない
export function withoutKnown(failures: Failure[], known: Failure[]): { counted: Failure[]; skipped: Failure[] } {
  const k = new Set(known.map(knownKey))
  return { counted: failures.filter(f => !k.has(knownKey(f))), skipped: failures.filter(f => k.has(knownKey(f))) }
}

// 変わった Go のパッケージ（go.mod・go.sum が変われば全部）。消えたパッケージ（Go のファイルが残っていないフォルダ）は流さない
export function goPackages(root: string, changed: string[]): string[] {
  if (changed.some(f => f === "go.mod" || f === "go.sum")) return ["./..."]
  const hasGo = (dir: string) =>
    existsSync(join(root, dir)) && readdirSync(join(root, dir)).some(f => f.endsWith(".go"))
  return [...new Set(changed.filter(f => f.endsWith(".go")).map(f => dirname(f)))]
    .filter(hasGo)
    .map(d => `./${d}`)
    .sort()
}

// 確かめはテストの枠で流す（scripts/mem-cap.ts。呼んだセッションの枠で流すと、typecheck がセッションの枠の上限で止められる）
const inTests = (cmd: string[]) => inSlice(cmd, "tests")

// integration の先頭（base）の lint と typecheck の誤り。先頭の sha ごとに覚えて使い回す（覚えるのは今の先頭の分だけ）。
// 確かめの worktree を base に切り替えて流し、head に戻す。止められて流しきれなければ、覚えずに理由（unrun）とログを返す
export async function tipErrors(
  common: string,
  tree: string,
  base: string,
  head: string,
  runStep: typeof runFull = runFull,
): Promise<Failure[] | { unrun: string; log: string }> {
  const dir = join(queueDir(common), "precheck", "tip")
  const file = join(dir, `${base}.json`)
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as Failure[]
  const logs = join(dir, short(base))
  mkdirSync(logs, { recursive: true })
  git(tree, "checkout", "-q", "-f", "--detach", base)
  const found: Failure[] = []
  try {
    for (const [name, cmd, parse] of [
      ["lint", inTests(LINT), (text: string) => lintFailures(text, tree)],
      ["typecheck", inTests(TYPECHECK), typecheckFailures],
    ] as const) {
      const log = join(logs, `${name}.log`)
      const ran = await runStep(cmd, tree, log)
      if (ran.code === 0) continue
      const text = readFileSync(log, "utf8")
      const why = stoppedOf(ran, text)
      if (why !== undefined) return { unrun: `integration の先頭の ${name}: ${why}`, log }
      found.push(...parse(text))
    }
  } finally {
    git(tree, "checkout", "-q", "-f", "--detach", head)
  }
  for (const f of readdirSync(dir)) if (f.endsWith(".json")) rmSync(join(dir, f), { force: true })
  writeFileSync(file, JSON.stringify(found))
  return found
}

// known はテスターが落としたと決めた物。atTip は integration の先頭の lint と typecheck の誤りか、止められた理由（落ちたときだけ読む）
async function checks(
  tree: string,
  changed: string[],
  logs: string,
  known: Failure[],
  atTip: () => Promise<Failure[] | { unrun: string; log: string }>,
): Promise<Check[]> {
  const out: Check[] = []
  const step = async (name: string, cmd: string[], parse?: (log: string) => Failure[]): Promise<boolean> => {
    const log = join(logs, `${name}.log`)
    const ran = await runFull(cmd, tree, log)
    if (ran.code === 0) {
      out.push({ ok: true, failures: [], skipped: [], log })
      return true
    }
    const text = readFileSync(log, "utf8")
    const why = stoppedOf(ran, text)
    if (why !== undefined) {
      out.push({ ok: false, failures: [], skipped: [], log, unrun: { step: name, why } })
      return false
    }
    const read = parse?.(text) ?? []
    // 普通に終わって読めなければ、段の落ち
    const found = read.length > 0 ? read : [unreadFailure(name)]
    const light = name === "lint" || name === "typecheck"
    const first = withoutKnown(found, known)
    const tip = light && first.counted.length > 0 ? await atTip() : []
    // 先頭の誤りが分からなければ、頼みの落ちかを決められない
    if ("unrun" in tip) {
      out.push({ ok: false, failures: [], skipped: [], log: tip.log, unrun: { step: name, why: tip.unrun } })
      return false
    }
    const { counted, skipped } = withoutKnown(found, [...known, ...tip])
    // 読めた落ちが全部知っている物なら通す
    const passed = counted.length === 0
    out.push({ ok: passed, failures: counted, skipped, log })
    return passed
  }
  mkdirSync(logs, { recursive: true })
  if (!(await step("lint", inTests(LINT), text => lintFailures(text, tree)))) return out
  if (!(await step("typecheck", inTests(TYPECHECK), typecheckFailures))) return out
  const unit = selectUnitTests(tree, changed)
  if (unit.kind === "all" || unit.tests.length > 0)
    await step("unit", inTests(unitCmd(unit.kind === "all" ? TEST_ROOTS : unit.tests, UNIT_CHECK_WORKERS)), bunFailures)
  const pkgs = goPackages(tree, changed)
  if (pkgs.length > 0) await step("go", capped(goTestCmd(pkgs), GO_MEM_GB), goFailures)
  return out
}

// ---- 入れる ----

type Merge =
  | { kind: "merged"; head: string }
  | { kind: "conflict"; files: string[] }
  | { kind: "unbuilt"; files: string[]; log: string }

// 確かめの worktree で、base にブランチ sha をマージする。engine.js は作り直す（衝突がそれだけなら解く）
function mergeIn(tree: string, base: string, sha: string, message: string, logs: string): Merge {
  git(tree, "checkout", "-q", "-f", "--detach", base)
  const clean = gitOk(tree, "merge", "--no-ff", "--no-edit", "-m", message, sha)
  const files = clean ? [] : git(tree, "diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean)
  if (!clean && !(files.length === 1 && files[0] === GENERATED.path)) {
    git(tree, "merge", "--abort")
    return { kind: "conflict", files }
  }
  const r = regenerateWith(logs)(tree)
  if (!r.ok) {
    if (clean) git(tree, "reset", "-q", "--hard", base)
    else git(tree, "reset", "-q", "--hard")
    return { kind: "unbuilt", files, log: r.log }
  }
  // 衝突したときは、作り直した物で解く
  if (!clean) {
    git(tree, "add", GENERATED.path)
    git(tree, "commit", "-q", "-m", message)
  } else if (git(tree, "status", "--porcelain", "--", GENERATED.path) !== "") {
    git(tree, "add", GENERATED.path)
    git(tree, "commit", "-q", "--amend", "--no-edit")
  }
  return { kind: "merged", head: git(tree, "rev-parse", "HEAD") }
}

function ensurePrecheck(main: string, tree: string): void {
  if (existsSync(join(tree, ".git"))) return
  git(main, "worktree", "add", "--detach", tree, "HEAD")
}

const SYNC = "bun scripts/merge-request.ts --sync"

// 用語集の md を変えた頼みと、衝突した頼み・--sync に出す文
const GLOSSARY_REFUSAL = `${GLOSSARY} はプロジェクト用語集から書き出す物で、直接直せない。integration の物に戻し（git checkout ${INTEGRATION} -- ${GLOSSARY}）、言葉は @matomezu/project-glossary:term-propose で提案する`

// 入れた結果。lines は頼んだワークルームへ送る文の行
type Integrated = { kind: ResultKind; lines: string[] }

type Direct =
  | { kind: "merged"; merge: string; pushed: Pushed; placed?: { main: string; pushed: Pushed } }
  | { kind: "later"; why: string }
  | { kind: "moving" }

// 頼みの差分（integration の先頭 base と、それに頼みを重ねた merged の違い）を、integration に入れるのと一緒に main にも置く。
// 先に integration を進めてから main を進める（いつ見ても main が integration の祖先であるように）。main に置けなければ何も動かさず、理由を返す
export function enterDirect(
  dir: string,
  main: string,
  base: string,
  merged: string,
  branch: string,
  sha: string,
  a: Addressee,
): Promise<Direct> {
  const later = (why: string): Direct => ({ kind: "later", why })
  return withMainLock(commonDir(dir), () => {
    const at = git(main, "rev-parse", "refs/heads/main")
    if (!isAncestor(dir, at, base)) return later("main が integration の祖先でない")
    if (isDirty(main)) return later("main の worktree に未コミットの変更がある")
    const ahead = entriesBetween(dir, at, base)
    const undone = new Set(ahead.map(e => e.reverts))
    // 戻した物が main に残っている間に、その戻し直しを差分で置くと、あとで main に合わせたときに戻し直しの分が消える
    if (ahead.some(e => undone.has(e.sha) && inMain(dir, at, e))) return later("戻した頼みが、まだ main に残っている")
    if (ahead.some(e => isRequest(e) && !undone.has(e.sha) && !inMain(dir, at, e) && sameTicket(e.addressee, a)))
      return later(`${a.ticket} の前の頼みが、まだ main に無い`)
    const direct = directCommit(dir, at, base, merged, `Put ${branch} (${short(sha)}) on main`)
    if (!direct || !unreadByTests(git(dir, "diff", "--name-status", at, direct)))
      return later("今の main に重ねられない")
    const merge = commitTree(
      dir,
      git(dir, "rev-parse", `${merged}^{tree}`),
      [base, sha, direct],
      integrateMessage(a, sha),
    )
    if (!advance(dir, merge, base)) return { kind: "moving" }
    // ここで進められなくても、direct は integration に入っているので、全部のテストのあとに main に入る
    // （integration を先に push し、origin でも main が integration の祖先であるように）
    const pushed = pushIntegration(dir)
    try {
      if (fastForward(main, at, direct) !== "done") return { kind: "merged", merge, pushed }
    } catch {
      return { kind: "merged", merge, pushed }
    }
    return { kind: "merged", merge, pushed, placed: { main: direct, pushed: pushMain(main) } }
  })
}

// 頼み（branch の sha）を integration に入れる。dir は git を流す worktree（頼んだ worktree でなく、main の worktree）
export async function integrate(
  dir: string,
  main: string,
  branch: string,
  sha: string,
  a: Addressee,
): Promise<Integrated> {
  const common = commonDir(dir)
  const tree = join(dirname(main), "matomezu-precheck")
  const lines: string[] = []
  const say = (line: string) => lines.push(line)
  const done = (kind: ResultKind): Integrated => ({ kind, lines })
  return withLock(precheckLock(common), async () => {
    ensurePrecheck(main, tree)
    for (let round = 0; round < 3; round++) {
      const base = refOf(dir, INTEGRATION_REF) ?? ""
      const logs = join(queueDir(common), "precheck", short(sha))
      const m = mergeIn(tree, base, sha, integrateMessage(a, sha), logs)
      if (m.kind === "conflict") {
        say(`integration と衝突した: ${m.files.join("、")}`)
        if (m.files.includes(GLOSSARY)) say(GLOSSARY_REFUSAL)
        say(`次: ${SYNC} で integration を取り込み、衝突を解いて流し直す`)
        return done("conflict")
      }
      if (m.kind === "unbuilt") {
        say(`integration に重ねた所で ${GENERATED.path} を作り直せなかった（${m.log}）`)
        say(`次: ${SYNC} で integration を取り込み、作り直しを直して流し直す`)
        return done("conflict")
      }
      const changed = git(tree, "diff", "--name-only", base, m.head).split("\n").filter(Boolean)
      if (changed.includes(GLOSSARY)) {
        say(`頼めない: ${GLOSSARY_REFUSAL}`)
        return done("refused")
      }
      const unread = unreadByTests(git(tree, "diff", "--name-status", base, m.head))
      if (!unread) {
        const results = await checks(tree, changed, logs, knownFailures(common), () =>
          tipErrors(common, tree, base, m.head),
        )
        const skipped = results.flatMap(r => r.skipped)
        if (skipped.length > 0)
          say(
            `数えなかった物（テスターが落としたと決めた物・integration の先頭にもある lint と typecheck の誤り）: ${skipped.map(describe).join("、")}`,
          )
        const failed = results.filter(r => !r.ok)
        if (failed.length > 0) {
          say("確かめで落ちた:")
          for (const r of failed) {
            if (r.unrun) say(`  ${r.unrun.step}: 流しきれなかった（${r.unrun.why}）。${r.log}`)
            for (const f of r.failures) say(`  ${f.title || f.where ? describe(f) : `${f.step}: ${r.log}`}`)
          }
          say("次: 直して流し直す")
          return done("failed")
        }
      }
      const direct = unread ? await enterDirect(dir, main, base, m.head, branch, sha, a) : undefined
      if (direct?.kind === "moving") continue
      const merge = direct?.kind === "merged" ? direct.merge : m.head
      if (direct?.kind !== "merged" && !advance(dir, merge, base)) continue
      const pushed = direct?.kind === "merged" ? direct.pushed : pushIntegration(dir)
      appendHistory(common, new Date(), branch, sha, "integrated", short(merge))
      say(`integration に入った: ${branch} ${short(sha)}（${short(merge)}）`)
      if (direct?.kind === "merged" && direct.placed) {
        const { main: at, pushed } = direct.placed
        appendHistory(common, new Date(), branch, sha, "direct", short(at))
        say(`main に入った（${short(at)}）。テストの読まない md だけなので、全部のテストを待たずに入れた`)
        if (!pushed.ok) say(`main の push に失敗（${pushed.why}）。次に main が進むときの push で追いつく`)
      } else if (direct)
        say(
          `main へは、全部のテストのあとに入る（${direct.kind === "later" ? direct.why : "main を進められなかった"}）`,
        )
      if (!pushed.ok) say(`integration の push に失敗（${pushed.why}）。次の頼みか revert の push で追いつく`)
      return done("integrated")
    }
    say("integration が動き続けて入れられなかった\n次: 流し直す")
    return done("moving")
  })
}

// revert のコミット sha を戻し直す。変わる物が無くても（衝突を解いたときに、もう戻してあった）、戻し直した印のコミットを置き、次の --sync で繰り返さない
function restoreRevert(dir: string, sha: string): boolean {
  const m = mergeTree(dir, "HEAD", `${sha}^`, sha)
  if (m.kind === "clean" && m.tree === git(dir, "rev-parse", "HEAD^{tree}"))
    return gitOk(dir, "commit", "--allow-empty", "-m", `Restore ${short(sha)}`, "-m", `This reverts commit ${sha}.`)
  return gitOk(dir, "revert", "--no-edit", sha)
}

// integration をこのブランチに取り込み、このブランチの頼みを戻した revert を戻し直す
export function sync(dir: string, branch: string): number {
  if (isDirty(dir)) {
    console.error("未コミットの変更がある")
    return 2
  }
  const head = git(dir, "rev-parse", "HEAD")
  const tip = refOf(dir, INTEGRATION_REF)
  if (!tip) {
    console.error("integration が無い")
    return 2
  }
  const restore = revertsToRestore(dir, head, tip, branch)
  // 戻し直す物があれば早送りにしない（revertsToRestore が、頼んだ sha をこのブランチの第 1 の親の並びで見分ける）
  if (!gitOk(dir, "merge", "--no-edit", ...(restore.length > 0 ? ["--no-ff"] : []), INTEGRATION)) {
    console.log("integration を取り込むと衝突した。解いてコミットしてから、もう一度 --sync を流す")
    if (restore.length > 0)
      console.log(
        `戻されたこのブランチの頼み（${restore.map(e => short(e.sha)).join("、")}）は、まだ戻し直していない。次の --sync が戻し直す`,
      )
    if (git(dir, "diff", "--name-only", "--diff-filter=U").split("\n").includes(GLOSSARY)) console.log(GLOSSARY_REFUSAL)
    return 1
  }
  for (const e of restore) {
    if (!restoreRevert(dir, e.sha)) {
      console.log(
        `戻されたこのブランチの頼みを戻し直せなかった（git revert ${short(e.sha)} が衝突）。解いて git revert --continue（変わる物が残らなければ git commit --allow-empty --no-edit）してから、もう一度 --sync を流す`,
      )
      return 1
    }
    console.log(`戻されたこのブランチの頼みを戻し直した（${short(e.sha)} を revert）`)
  }
  console.log(`integration ${short(tip)} を取り込んだ`)
  return 0
}

async function request(argv: string[]): Promise<number> {
  const a = parseArgs(argv)
  if (typeof a === "string") {
    console.error(`${a}\n${USAGE}`)
    return 2
  }
  const dir = git(process.cwd(), "rev-parse", "--show-toplevel")
  const common = commonDir(dir)
  const main = mainWorktree(dir)
  if (!main) {
    console.error("main を checkout している worktree が無い")
    return 2
  }
  const branch = gitOk(dir, "symbolic-ref", "-q", "HEAD") ? git(dir, "symbolic-ref", "--short", "HEAD") : undefined
  if (a.sync) {
    if (!branch) {
      console.error("ブランチを checkout していない")
      return 2
    }
    return sync(dir, branch)
  }
  ensureIntegration(dir)
  const sha = git(dir, "rev-parse", "HEAD")
  // main を先に読む（あとに読むと、間に md だけの頼みで両方が進んだとき、main が古い integration の外に見える）
  const mainSha = git(dir, "rev-parse", "refs/heads/main")
  const tip = refOf(dir, INTEGRATION_REF) ?? ""
  const why = refusal({
    branch,
    // git() は前後の空白を落とし、はじめの行の印の列がずれるので、末尾だけ落とす
    changes: execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
      cwd: dir,
      encoding: "utf8",
    }).trimEnd(),
    inIntegration: isAncestor(dir, sha, tip),
    mainOnIntegration: isAncestor(dir, mainSha, tip),
    otherMail: otherMailCommits(dir, sha, tip),
    sha,
  })
  if (why || !branch) {
    console.error(`頼めない: ${why}`)
    return 2
  }
  const addressee = addresseeFor(a, branch, a.host ? undefined : requesterWorkroom())
  if (typeof addressee === "string") {
    console.error(`頼めない: ${addressee}`)
    return 2
  }
  const now = new Date()
  const r: Queued = { id: requestId(now, sha), branch, sha, worktree: dir, at: now.toISOString(), addressee }
  const placed = place(common, r, (x, y) => isAncestor(dir, x, y), fixOfRed(dir))
  if (!runnerRunning(common)) await startRunner(main, dir)
  console.log(placedText(placed, short(sha)))
  const stopped = watchStopped(common, now)
  if (stopped !== undefined)
    console.log(
      `結果を送る見張りが回っていない（最後に見張った時刻: ${stopped}）。main_manager に send_message で知らせる。結果は ${resultsDir(common)} に残る`,
    )
  const tester = testerStopped(common, now)
  if (tester !== undefined)
    console.log(`テスターが回っていない（最後に動いた時刻: ${tester}）。main_manager に send_message で知らせる`)
  return 0
}

export function placedText(p: Placed, sha: string): string {
  const ahead = p.ahead > 0 ? `前に ${p.ahead} 件` : "すぐ入れる"
  const head =
    p.kind === "same"
      ? `${sha} はもう並んでいる（${ahead}）`
      : p.kind === "replaced"
        ? `並んでいた ${short(p.old)} を ${sha} に置き換えた（${ahead}）`
        : `並べた: ${sha}（${ahead}）`
  return `${head}\n結果はテスターが send_message で届ける。待たずに次の作業へ進んでよい（落ちたと届いたら、このブランチに戻って直す）`
}

if (import.meta.main) process.exit(await request(process.argv.slice(2)))
