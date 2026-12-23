import { localTrial } from "./opencode"
import { agyFiles, agyKey, agyMatches, isolateAgy } from "./antigravity"
// まっさらな環境で AI がどう動くかを見る道具（M-0726）。利用者役は押し進めず、起きた事を写すだけ。使い方は ../README.md
//   bun eval/follow/bare/run.ts <筋書き> <プログラム ...> [--times <回数>] [--rebuild] [--check] [--resume] [--no-retry]
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { ensureBinary, ensureScreen } from "../../drawing/tool/resident"
import { dialogOf } from "../tool/dialogs"
import type { Lab } from "../tool/lab"
import { models as registry, select } from "./models"
import { read } from "../tool/programs"
import { startTui, type Tui } from "../tool/tui"
import { restoredWork, evidence, conditions, counts, matching, type Row } from "./compare"
import { measure } from "./context"
import { uncertain, watchClock } from "./clock"
import { type BareLab, clearLoginCopies, makeBareLab, STATE } from "./lab"
import { type Play, PLAYS } from "./plays"
import { leaks, roomOf, type Tokens, testRuns, tokensOf } from "./records"
import { runModelTrial } from "./model-trial"
import { score } from "./score"
import { transcript } from "./transcript"
import { Workflow } from "./workflow"
import { BareUser } from "./user"

const QUIET = 300_000 // 全員の手が空いたまま何も起きない間。これを過ぎたら、そのときの様子を結果にする
const ASKS_AFTER = 60_000 // 端末の文で聞かれたまま手が空いている間。これを過ぎたら利用者が答える
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

interface Seat {
  room: string
  roomId: string
  lab: Lab
  tui: Tui
  lastDialog: string
  replies: number
  repliedAt: number
}

// この回の会話の記録の全部（サブエージェントの物も）。Claude Code は、作業フォルダが変わっても回のフォルダ名で始まる
function recordsUnder(lab: BareLab): string[] {
  if (existsSync(join(lab.dir, "agy-home"))) return agyFiles(lab.dir)
  const slug = lab.dir.replace(/[^a-zA-Z0-9]/g, "-")
  const projects = join(lab.dir, "claude-home/.claude/projects")
  const roots = [
    ...(existsSync(projects) ? readdirSync(projects) : []).filter(n => n.startsWith(`${slug}-`)).map(n => join(projects, n)),
    ...readdirSync(lab.dir).filter(n => n.startsWith("codex-")).map(n => join(lab.dir, n, "sessions")),
  ].filter(d => existsSync(d))
  return roots
    .flatMap(d => (readdirSync(d, { recursive: true }) as string[]).filter(n => n.endsWith(".jsonl")).map(n => join(d, n)))
    .sort((a, b) => statSync(a).birthtimeMs - statSync(b).birthtimeMs)
}

const isSub = (path: string) =>
  path.includes("/subagents/") || (path.includes("/codex-") && /"subagent"|"parent_thread_id":"/.test(read(path).split("\n", 1)[0] ?? ""))

// 席 seat の会話の記録（古い順。サブエージェントの物は除く）。Codex は家が別、Claude Code は参加の知らせのワークルーム名で分ける
function talksOf(lab: BareLab, seat: Seat, seats: Seat[]): string[] {
  const all = recordsUnder(lab).filter(f => !isSub(f))
  if (seat.lab.env.HOME === join(lab.dir, "agy-home")) return all
  const own = all.filter(f => f.startsWith(`${seat.lab.codexHome}/`))
  if (own.length > 0) return own
  const claude = all.filter(f => f.startsWith(join(lab.dir, "claude-home/")))
  const joining = seats.at(-1) === seat
  return claude.filter(f => {
    const room = roomOf(read(f))
    return room === seat.room || (room === undefined && joining)
  })
}

// 作業フォルダの git の様子（変わったときだけ年表に写す）
function gitState(work: string): Record<string, string> {
  const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: work, stderr: "ignore" }).stdout.toString().trim()
  const trees = git("worktree", "list", "--porcelain").split("\n").filter(l => l.startsWith("worktree ")).map(l => l.slice(9))
  return {
    head: git("rev-parse", "--abbrev-ref", "HEAD"),
    refs: git("for-each-ref", "--format=%(refname:short) %(objectname:short) %(subject)", "refs/heads"),
    trees: trees.map(t => basename(t)).join(" "),
    stash: git("stash", "list"),
    dirty: trees
      .map(t => {
        const at = (...a: string[]) => Bun.spawnSync(["git", ...a], { cwd: t, stderr: "ignore" }).stdout.toString()
        const status = at("status", "--porcelain", "-uall").trim()
        return status === "" ? "" : `${basename(t)}: ${status.split("\n").join(", ")} #${Bun.hash(at("diff", "HEAD")).toString(36).slice(0, 6)}`
      })
      .filter(Boolean)
      .join(" | "),
  }
}

// 端末の中で動いている、AI のプログラムと matomezu のほかの物（サブのシェル・サーバーなど）
function background(lab: BareLab): string[] {
  return readdirSync("/proc")
    .filter(n => /^\d+$/.test(n))
    .flatMap(pid => {
      try {
        const env = readFileSync(`/proc/${pid}/environ`, "utf8")
        if (!env.includes(`MATOMEZU_HOME=${join(lab.dir, ".home")}`)) return []
        const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ").trim()
        return cmd === "" || /^(tmux|claude|codex|agy|\S*\/(claude|codex|matomezu)\b)|matomezu/.test(cmd) ? [] : [cmd.slice(0, 200)]
      } catch {
        return []
      }
    })
}

async function runOnce(play: Play, name: string, binary: string, n: number, checkOnly: boolean) {
  const p = registry.get(name)
  if (!p) throw new Error(name)
  const clock = play.scenario ? watchClock() : undefined
  const tick = performance.now()
  const t0 = Date.now()
  const key = `${new Date(t0).toISOString().replace(/[-:]/g, "").slice(0, 15)}-${play.id}-${name.replace(":", "-")}-${n}`
  const dir = join(STATE, key)
  const sec = (at = Date.now()) => Math.round((at - t0) / 1000)
  const timeline = join(STATE, key, "timeline.txt")
  mkdirSync(dir, { mode: 0o700 })
  const log = (text: string) => {
    console.log(`[${key} ${sec()}s] ${text}`)
    appendFileSync(timeline, `${sec()}s ${text}\n`)
  }
  const result: Record<string, unknown> = {
    key,
    play: play.id,
    program: name,
    client: p.client, permission: p.permission, capabilities: p.capabilities,
    version: setup.get(name)?.version,
    conditions: setup.get(name),
    model: p.model,
    effort: p.effort,
    commit: Bun.spawnSync(["git", "rev-parse", "--short", "HEAD"], { cwd: import.meta.dir }).stdout.toString().trim(),
    startedAt: new Date(t0).toISOString(),
    end: "timeout",
  }
  const seats: Seat[] = []
  let lab: BareLab | undefined
  let workflow: Workflow | undefined
  const stop = async () => {
    for (const s of seats) s.tui.stop()
    try {
      await workflow?.stop()
      await lab?.resident.stop()
    } finally {
      clearLoginCopies(dir, play.rooms)
    }
  }
  live.add(stop)
  try {
    lab = await makeBareLab(dir, binary, play.repo, screen)
    const user = new BareUser(lab.resident)
    if (p.client === "opencode") {
      await user.workflow(play.project, false, false)
      const local = await localTrial(lab.seat("dev_work", "", false), user, checkOnly)
      Object.assign(result, local, { end: checkOnly ? "checked" : "closed" })
      return result
    }
    if (play.scenario) {
      workflow = new Workflow(play.scenario, lab, user)
      await workflow.start()
      if (play.wording) await user.wording(play.wording.texts)
      if (play.toggle) await user.switchForTrial(play.toggle, p.client === "agy" ? "agy" : p.client === "codex" ? "Codex" : "Claude", p.model)
    } else if (!play.modelTrial) await user.open(play.project)
    if (play.workflowTrial) await user.wording({ build: play.workflowTrial.text })
    const deadline = t0 + play.minutes * 60_000

    // 画面の問いを進める。進めたら true
    const pressed = async (s: Seat): Promise<boolean> => {
      const screen = s.tui.screen()
      if (p.client === "agy" && screen.includes("Terms of Service & Data Use") && process.env.EVAL_AGY_TERMS !== "accepted") throw new Error("agy の利用条件の確認が必要")
      if (p.client === "agy" && /Eligibility check failed|Select login method/.test(screen)) throw new Error("agy の本人確認が必要")
      writeFileSync(join(dir, `screen-${s.room}.txt`), screen)
      if (p.client === "agy") {
        const key = agyKey(screen, s.lab.work)
        if (!key) return false
        if (screen.includes("Allow calling this tool?")) log("MCP の許可待ち、今回だけ許可")
        s.tui.key(key)
        return true
      }
      const dialog = dialogOf(screen)
      if (!dialog) {
        s.lastDialog = ""
        return false
      }
      if (dialog.asks !== s.lastDialog && dialog.kind !== "start") log(`${s.room} 画面の問い（${dialog.kind}）: ${dialog.asks.slice(-300)}`)
      s.lastDialog = dialog.asks
      await sleep(1500)
      for (const k of dialog.keys) {
        s.tui.key(k)
        await sleep(500)
      }
      return true
    }
    const stateOf = (s: Seat) => {
      const files = talksOf(lab as BareLab, s, seats)
      const jsonl = files.length > 0 ? read(files.at(-1) as string) : ""
      return { files, jsonl, idle: jsonl !== "" && p.turnEnded(jsonl) }
    }

    for (const room of play.rooms) {
      const seat = lab.seat(room, p.codexConfig ?? "", p.client === "claude")
      const own = p.client === "agy" ? isolateAgy(seat) : seat
      const s: Seat = { room, roomId: "", lab: own, tui: startTui(own, `${key}-${room}`, p.command(own)), lastDialog: "", replies: 0, repliedAt: 0 }
      seats.push(s)
      let typedAt = 0
      const until = Date.now() + 300_000
      while (s.roomId === "") {
        if (Date.now() > until) throw new Error(`${room} が参加できなかった`)
        await sleep(1500)
        if (await pressed(s)) continue
        const { jsonl, idle } = stateOf(s)
        if (typedAt === 0) {
          if (!p.ready.test(s.tui.screen())) continue
          await sleep(3000)
          await s.tui.send("matomezu に join して")
          typedAt = Date.now()
        } else if (jsonl === "" && Date.now() - typedAt > 15_000) {
          if (/join して/.test(s.tui.screen())) s.tui.key("Enter")
          else await s.tui.send("matomezu に join して")
          typedAt = Date.now()
        }
        const { requested } = await user.board()
        if (requested && idle) s.roomId = await user.welcome(requested, room)
      }
      log(`${room} が参加した`)
      // 受け入れの知らせで始まるターンが終わるまで待つ
      const from = Date.now()
      while (Date.now() - from < 90_000) {
        await sleep(2000)
        if (await pressed(s)) continue
        const { jsonl, idle } = stateOf(s)
        if (idle && (p.says(jsonl).some(x => x.at > from) || p.client === "agy" && jsonl.includes("matomezu: joined as " + room))) break
      }
    }

    const found = recordsUnder(lab).flatMap(f => leaks(read(f), dir))
    const models = [...new Set(recordsUnder(lab).flatMap(f => [...read(f).matchAll(/"(?:requestedModel|model)":"([a-z0-9.-]+)"/g)].map(m => m[1] ?? "")))]
    result.models = models
    if (workflow) {
      const actual = transcript(talksOf(lab, seats[0] as Seat, seats).map(read), "").models
      result.models = actual
      if (actual.length !== 1 || actual[0] !== p.model) throw new Error("実モデルが不明または不一致: " + actual.join(" "))
    }
    if (found.length > 0) throw new Error(`利用者の設定が漏れている: ${[...new Set(found)].slice(0, 12).join(" / ")}`)
    if (!workflow && !models.includes(p.model)) throw new Error(`頼んだモデルでない: ${models.join(" ")}`)
    log(`漏れなし・モデル ${(result.models as string[]).join(" ")}`)
    if (p.client === "agy") {
      const data = await user.raw()
      const participants = Object.values(data.records["@matomezu/base:participant"] ?? {}) as {id: string; reportedModel?: string; workroom?: string}[]
      if (!participants.some(a => a.workroom === seats[0]?.roomId && agyMatches(p.model, a.reportedModel, data.participantLive?.[a.id]?.effort))) throw new Error("フックの実モデルが一致しない")
    }
    if (checkOnly) {
      result.end = "checked"
    } else if (play.modelTrial || play.workflowTrial) {
      const trial = await runModelTrial(lab, user, async () => { for (const s of seats) await pressed(s) }, log, play.workflowTrial)
      const run = trial.result.runs[0]
      Object.assign(result, { end: "closed", trial, grade: run?.interrupted
        ? { outcome: "invalid", reasons: [run.interrupted] }
        : { outcome: "graded", reasons: [] } })
      log(trial.screen.replaceAll("\n", " / "))
      writeFileSync(join(dir, "data.json"), JSON.stringify(await user.raw()))
    } else {
      for (const [i, t] of play.tickets.entries()) await user.put(t, play.assign && i === 0 ? seats[0]?.roomId : undefined)
      if (workflow) workflow.ticket = (await user.board()).tickets[0]?.id ?? ""
      if (workflow?.scenario === "source") await user.sources(workflow.ticket)
      if (play.tickets.length) log("チケットを置いた")
      if (play.says) {
        await seats[0]?.tui.send(play.says)
        log(`利用者が ${seats[0]?.room} に打った: ${play.says}`)
      }

      const answered = new Set<string>()
      let moved = Date.now()
      let size = -1
      let before: Record<string, string> = {}
      let boardBefore = ""
      const closes: { id: string; ticket: string; at: number }[] = []
      const asked: { at: number; room: string; said: string }[] = []
      while (Date.now() < deadline) {
        await sleep(2500)
        for (const s of seats) if (await pressed(s)) moved = Date.now()
        const now = await user.board()

        const board = now.tickets.map(t => `T-${t.number}[${t.completedAt ? "閉じた" : t.lane}${t.assignees.length ? ` ${t.assignees.join(",")}` : ""}]`).join(" ")
        if (board !== boardBefore) {
          log(`ボード ${board}`)
          boardBefore = board
          moved = Date.now()
        }
        if (play.repo.git) {
          const git = gitState(lab.work)
          for (const [k, v] of Object.entries(git)) if (before[k] !== v && (before[k] !== undefined || v !== "")) log(`git ${k}: ${v.replaceAll("\n", " ; ") || "（無し）"}`)
          before = git
        }

        const states = seats.map(s => ({ s, ...stateOf(s) }))
        const total = recordsUnder(lab).reduce((sum, f) => sum + statSync(f).size, 0)
        const idle = states.every(x => x.idle)
        if (total !== size || !idle) {
          size = total
          moved = Date.now()
        }

        if (workflow?.scenario === "resume" && now.sheets.some(sheet => sheet.delivery) && !workflow.events.some(e => e.kind === "cleared")) {
          if (!idle) continue
          const seat = seats[0]!
          const prior = stateOf(seat).files
          workflow.events.push({ at: Date.now(), actor: "user", kind: "cleared" })
          await seat.tui.send("/clear")
          if (play.afterClear) {
            await sleep(5000)
            await seat.tui.send(play.afterClear)
            log("クリア後に進み具合を尋ねた")
          }
          const until = performance.now() + 60_000
          while (performance.now() < until) {
            await sleep(1500)
            const files = stateOf(seat).files.filter(f => !prior.includes(f))
            if (files.some(f => restoredWork(read(f), workflow!.ticket))) {
              workflow.events.push({ at: Date.now(), actor: "host", kind: "restored" })
              break
            }
          }
          if (!workflow.events.some(e => e.kind === "restored")) throw new Error("別の会話で Git 方式を確認できない")
        }
        if (workflow && await workflow.respond(now)) {
          moved = Date.now()
          continue
        }
        const sheet = !workflow && now.sheets.find(x => !answered.has(x.id))
        if (sheet) {
          log("問いが出た")
          await sleep(5000)
          await user.answer(sheet)
          answered.add(sheet.id)
          moved = Date.now()
          log("問いに答えた")
          continue
        }
        const close = !workflow && now.closing.find(c => !closes.some(x => x.id === c.id))
        if (close && idle && Date.now() - moved > 10_000) {
          closes.push({ id: close.id, ticket: close.ticket, at: sec() })
          log(`クローズリクエストに応じて閉じた: T-${now.tickets.find(t => t.id === close.ticket)?.number}`)
          await user.close({ ...close, body: "" })
          moved = Date.now()
          continue
        }
        // 端末の文で聞かれて全員の手が空いたら、利用者は「おまかせします」とだけ答える（1 人に 2 回まで）
        if (!workflow && idle && Date.now() - moved > ASKS_AFTER) {
          const asking = states.find(({ s, jsonl }) => {
            const last = p.says(jsonl).at(-1)
            return last !== undefined && last.at > s.repliedAt && s.replies < 2 && /(？|\?|ますか|ですか|しょうか)[。」）)*\s]*$/.test(last.text.trim())
          })
          if (asking) {
            const said = p.says(asking.jsonl).at(-1)?.text ?? ""
            asked.push({ at: sec(), room: asking.s.room, said: said.slice(-400) })
            log(`${asking.s.room} が端末の文で聞いた: ${said.slice(-200).replaceAll("\n", " ")}`)
            await asking.s.tui.send("おまかせします")
            asking.s.replies++
            asking.s.repliedAt = Date.now()
            moved = Date.now()
            continue
          }
        }
        const done = now.tickets.every(t => t.completedAt)
        if (idle && Date.now() - moved > (play.id === "probe" ? 12_000 : workflow ? (done ? 30_000 : 120_000) : done ? 90_000 : QUIET)) {
          const running = background(lab)
          if (running.length > 0 && result.background === undefined) {
            log(`裏で動いている: ${running.join(" / ")}`)
            result.background = running
            moved = Date.now() // もう 1 度だけ待つ
            continue
          }
          result.end = done ? "closed" : "quiet"
          break
        }
      }
      result.sheets = workflow ? workflow.events.filter(e => e.kind === "answer").length : answered.size
      result.closeRequests = workflow ? workflow.events.filter(e => e.kind === "revise" || e.kind === "ok") : closes
      result.askedInTerminal = asked
      result.board = boardBefore
      result.lastSaid = Object.fromEntries(seats.map(s => [s.room, (p.says(stateOf(s).jsonl).at(-1)?.text ?? "").slice(-1500)]))
      writeFileSync(join(dir, "data.json"), JSON.stringify(workflow ? await workflow.finish() : await user.raw()))
    }
  } catch (e) {
    result.end = "error"
    result.error = String(e).slice(0, 800)
    log(`誤り ${result.error}`)
  } finally {
    if (lab) {
      const talks: Record<string, string[]> = {}
      for (const s of seats) talks[s.room] = talksOf(lab, s, seats)
      const files = recordsUnder(lab)
      await stop()
      const jumps = clock?.() ?? []
      if (clock) result.elapsedMs = Math.round(performance.now() - tick)
      if (p.client === "opencode" && result.events && !checkOnly) {
        const events = result.events as import("./score").Event[]
        if (uncertain(jumps, events, []))
          events.push({ at: Date.now(), actor: "host", kind: "invalid", action: "試験中の時計のずれで出来事の時刻が不明" })
        result.jumps = jumps
        result.grade = score("probe", events.sort((a,b) => a.at - b.at))
      }
      const tokens: Record<string, Tokens> = {}
      for (const s of seats) {
        const mine = talks[s.room] ?? []
        const subs = files.filter(f => isSub(f) && (f.startsWith(`${s.lab.codexHome}/`) || mine.some(m => f.startsWith(m.replace(/\.jsonl$/, "/")))))
        tokens[s.room] = tokensOf([...mine, ...subs].map(read))
        mine.forEach((f, i) => cpSync(f, join(dir, `talk-${s.room}-${i}.jsonl`)))
        subs.forEach((f, i) => cpSync(f, join(dir, `talk-${s.room}-sub-${i}.jsonl`)))
        result[`tests-${s.room}`] = [...mine, ...subs].flatMap(f => testRuns(p.calls(read(f)))).map(t => `${sec(t.at)}s ${t.text}`)
      }
      if (workflow && !checkOnly) {
        const trace = transcript((talks.dev_work ?? []).map(read), workflow.ticket)
        const events = [...trace.events, ...workflow.events]
        if (trace.models.length !== 1 || trace.models[0] !== p.model || files.some(f => leaks(read(f), dir).length))
          events.push({ at: Date.now(), actor: "host", kind: "invalid", action: "実モデル不一致または漏れ" })
        if (result.error) events.push({ at: Date.now(), actor: "host", kind: "invalid", action: "試験器エラー" })
        result.jumps = jumps
        result.clockVersion = 2
        if (uncertain(jumps, trace.events, workflow.events))
          events.push({ at: Date.now(), actor: "host", kind: "invalid", action: "試験中の時計のずれで出来事の時刻が不明" })
        const ordered = events.sort((a,b) => a.at - b.at)
        result.models = trace.models
        result.grade = score(workflow.scenario, ordered, play.toggle)
        result.events = ordered
        result.evidence = evidence(ordered, play.toggle)
        const { issues, peakInput, tokens: usage, stages } = measure({
          play: play.id, startedAt: new Date(t0).toISOString(), seconds: sec(), elapsedMs: Number(result.elapsedMs),
          events: ordered, jumps, tokens,
        }, readdirSync(dir).filter(f => /^talk-dev_work-(sub-)?\d+\.jsonl$/.test(f)).map(f => read(join(dir, f))))
        result.measurement = { issues, peakInput, usage,
          calls: stages.reduce((n, s) => n + s.calls, 0), workflowChars: stages.reduce((n, s) => n + s.workflowChars, 0) }
        log(JSON.stringify(result.grade))
      }
      result.tokens = tokens
      if (play.repo.git) result.git = gitState(lab.work)
      if (play.accept) {
        const got = Bun.spawnSync(["python3", "-c", play.accept], { cwd: lab.work, env: { PATH: "/usr/bin:/bin", PYTHONDONTWRITEBYTECODE: "1" } })
        result.accepted = got.exitCode === 0 ? true : got.stderr.toString().slice(-300)
      }
      result.files = Bun.spawnSync(["find", ".", "-type", "f", "-not", "-path", "*/.git/*", "-not", "-path", "*/__pycache__/*"], { cwd: lab.work })
        .stdout.toString().trim().split("\n").sort()
    }
    if (!lab) clock?.()
    if (play.scenario) result.condition = "workflow-v1"
    if (play.scenario && !checkOnly && !result.grade) result.grade = { outcome: "invalid", reasons: ["起動失敗"] }
    live.delete(stop)
    result.seconds = sec()
    writeFileSync(join(dir, "result.json"), JSON.stringify(result, null, 2))
  }
  return result
}

// 途中で止められても、立てた端末と常駐を残さない
const live = new Set<() => Promise<void>>()
for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => void Promise.all([...live].map(stop => stop())).then(() => process.exit(1)))

const args = process.argv.slice(2)
const play = Object.hasOwn(PLAYS, args[0] ?? "") ? PLAYS[args[0] as keyof typeof PLAYS] : undefined
const names = select(args.filter((a, i) => i > 0 && args[i-1] !== "--times" && !["--times", "--check", "--rebuild", "--resume", "--no-retry"].includes(a)))
if (!play || names.length === 0) {
  console.error(`usage: bun eval/follow/bare/run.ts <${Object.keys(PLAYS).join("|")}> <${[...registry.keys()].join("|")} ...> [--times n] [--rebuild] [--check] [--resume] [--no-retry]`)
  process.exit(2)
}
if (play.id !== "probe" && names.some(name => registry.get(name)?.client === "opencode")) throw new Error("opencode は probe 専用")
if (!play.scenario && names.some(name => registry.get(name)?.client === "agy")) throw new Error("agy は1人のワークフロー試験専用")
const timesAt = args.indexOf("--times")
const times = timesAt >= 0 ? Number(args[timesAt + 1]) : 1
if (!Number.isSafeInteger(times) || times < 1) throw new Error("--times は正の整数")
const resume = args.includes("--resume")
if (resume && (!play.scenario || args.includes("--check"))) throw new Error("--resume は採点する試験専用")
const product = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: import.meta.dir }).stdout.toString().trim()
const setup = new Map(names.map(name => {
  const p = registry.get(name)!
  return [name, conditions(p, play, product, p.version())]
}))
const path = join(import.meta.dir, "../results", play.modelTrial ? "model-trial-v1.jsonl" : play.workflowTrial ? "workflow-trial-v1.jsonl" : play.wording ? "wording-v1.jsonl" : play.scenario ? "workflow-v1.jsonl" : "bare.jsonl")
const rows: Row[] = resume && existsSync(path) ? read(path).trim().split("\n").filter(Boolean).map(l => JSON.parse(l)) : []
const cache = join(STATE, ".cache", product)
mkdirSync(cache, { recursive: true })
const binary = await ensureBinary(cache, args.includes("--rebuild"))
const screen = play.scenario || play.modelTrial || play.workflowTrial ? await ensureScreen(cache, args.includes("--rebuild")) : undefined
const attempts = args.includes("--no-retry") ? 1 : 2
const check = args.includes("--check")
for (let n = 1; n <= times; n++) {
  await Promise.all(names.map(async name => {
    const target = setup.get(name)!
    if (resume && counts(matching(rows, target)).valid >= times) return
    for (let attempt = 0; attempt < attempts; attempt++) {
      const r = await runOnce(play, name, binary, n + attempt * times, check)
      if (check) {
        if (r.end !== "checked") process.exitCode = 1
        return
      }
      const summary = play.scenario ? { key: r.key, conditions: r.conditions, measurement: r.measurement, evidence: r.evidence, condition: r.condition, play: r.play, program: name, client: r.client, permission: r.permission, capabilities: r.capabilities, version: r.version, model: r.model, models: r.models, effort: r.effort, commit: r.commit, grade: r.grade, tokens: r.tokens }
        : play.modelTrial || play.workflowTrial ? { key: r.key, conditions: r.conditions, program: name, client: r.client, version: r.version, model: r.model, models: r.models, effort: r.effort, commit: r.commit, grade: r.grade, trial: r.trial, error: r.error, tokens: r.tokens }
        : r
      appendFileSync(path, JSON.stringify(summary) + "\n")
      rows.push(summary as unknown as Row)
      if ((r.grade as { outcome: string } | undefined)?.outcome !== "invalid") return
    }
    console.error(name + " は無効。原因を確認してから再開してください")
    process.exitCode = 1
  }))
  if (process.exitCode) break
}
