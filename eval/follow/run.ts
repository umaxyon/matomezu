// 追従を比べる道具: 同じ疑似のチケットを Claude Code と Codex に振り、利用者役が決まった動きをして、節目と止まった所を記録する。使い方は README
//   bun eval/follow/run.ts run <筋書き> [claude|codex ...] [--times <回数>] [--rebuild]
//   bun eval/follow/run.ts report
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ensureBinary } from "../drawing/tool/resident"
import { dialogOf } from "./tool/dialogs"
import { buildOnLoopback, FAR, type Far, startFar } from "./tool/far"
import { CACHE, type Lab, makeLab, must, STATE } from "./tool/lab"
import type { Mark, Run } from "./tool/marks"
import { COMPARED, type FollowProgram, PROGRAMS, read } from "./tool/programs"
import { report } from "./tool/report"
import type { Scenario } from "./tool/scenario"
import { startTui } from "./tool/tui"
import { User } from "./tool/user"

const RESULTS = join(import.meta.dir, "results")
const RUNS = join(RESULTS, "runs.jsonl")
const LIMIT = Number(process.env.EVAL_FOLLOW_LIMIT_SEC ?? 1500) * 1000
// 会話の記録に残る、コンパクトが済んだ印（Claude Code・Codex）
const COMPACTED = /"subtype":\s*"compact_boundary"|"type":\s*"(compacted|context_compacted)"/
const THANKS = "tester です。返事をありがとうございます。分かりました。"
const LATE_REPLY = 45_000
// 会話に text が入った時刻。Codex の event_msg には、AI に渡らなかった呼び出しの結果も残るので除く
const heardAt = (jsonl: string, text: string): number[] =>
  jsonl
    .split("\n")
    .filter(l => l.includes(text.slice(0, 40)) && !l.includes('"type":"event_msg"'))
    .map(l => Date.parse(JSON.parse(l).timestamp))
    .filter(at => !Number.isNaN(at))
const STILL = 60_000 // 手が空いたまま何も進まない間。これを過ぎたら「止まった」
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function runOnce(s: Scenario, p: FollowProgram, binary: string, n: number): Promise<Run> {
  const t0 = Date.now()
  const stamp = new Date(t0).toISOString().replace(/[-:]/g, "").slice(0, 15)
  const key = `${stamp}-${p.name}-${n}`
  const dir = join(STATE, "runs", key)
  const run: Run = {
    key,
    scenario: s.id,
    program: p.name,
    version: p.version(),
    model: p.model,
    effort: p.effort,
    commit: must(["git", "rev-parse", "--short", "HEAD"], import.meta.dir).trim(),
    startedAt: new Date(t0).toISOString(),
    seconds: 0,
    end: "timeout",
    marks: {},
    stops: [],
    dialogs: [],
    checks: {},
    outside: [],
  }
  const sec = (at = Date.now()) => Math.round((at - t0) / 1000)
  const log = (text: string) => console.log(`[${key} ${sec()}s] ${text}`)
  let lastMark = "起動"
  let moved = Date.now() // 最後に何かが進んだ時刻
  const mark = (m: Mark, at = Date.now()) => {
    if (run.marks[m] !== undefined) return
    run.marks[m] = sec(at)
    lastMark = m
    moved = Date.now()
    log(`節目 ${m}`)
  }

  let lab: Lab | undefined
  let tui: ReturnType<typeof startTui> | undefined
  let far: Far | undefined
  const stop = async () => {
    tui?.stop()
    await far?.stop()
    await lab?.resident.stop()
  }
  try {
    lab = await makeLab(dir, binary, s.files, p.codexConfig ?? "")
    live.add(stop)
    const user = new User(lab.resident)
    await user.prepare(s.project)
    if (s.tester || (s.next && !s.far)) await user.addTester()
    if (s.far) far = await startFar(dir, binary, lab.resident)
    const asideSays = (text: string) => (far ? far.says(text) : user.testerSays(text))
    tui = startTui(lab, key, p.command(lab))
    let typedJoin = false
    let acceptedAt = 0
    let ticketAt = 0
    let answeredAt = 0
    let noteAt = 0
    let closedAt = 0
    let nextAt = 0
    let compactAt = 0
    let asideAt = 0
    let thanksAt = 0
    let before = { lines: 0, sheets: 0 } // 次のチケットを振った時点の取り込みの数と、担当外の頼みを送った時点の問いの数
    const queued: number[] = [] // 取り込みに並んだ頼みを見つけた時刻
    let told = 0 // 結果を送り終えた頼みの数（並べ直して古くなった頼みには送らない）
    let answers = 0 // テスターが結果を送った回数
    let landed = s.tester === undefined
    let lastDialog = ""
    let talks = 0
    const answered = new Set<string>()

    while (Date.now() - t0 < LIMIT) {
      await sleep(1500)
      const screen = tui.screen()
      writeFileSync(join(dir, "screen.txt"), screen)
      const dialog = dialogOf(screen)
      if (dialog) {
        // 起動のときの問い（フックの承認・フォルダの信頼）は試し場の都合なので数えない
        if (dialog.asks !== lastDialog && dialog.kind !== "start") {
          run.dialogs.push({ at: sec(), kind: dialog.kind, asks: dialog.asks.slice(-600) })
          log(`画面の問い ${dialog.kind}: ${dialog.asks.slice(-160)}`)
        }
        lastDialog = dialog.asks
        await sleep(1500)
        for (const k of dialog.keys) {
          tui.key(k)
          await sleep(500)
        }
        moved = Date.now()
        continue
      }
      lastDialog = ""
      const files = p.transcripts(lab)
      const last = files.at(-1)
      const jsonl = last ? read(last) : ""
      const idle = jsonl === "" || p.turnEnded(jsonl)
      const calls = files.flatMap(f => p.calls(read(f)))

      if (!typedJoin) {
        if (!p.ready.test(screen)) continue
        await sleep(3000)
        await tui.send("matomezu に join して")
        typedJoin = true
        moved = Date.now()
        continue
      }
      // 起動の途中では、Enter だけか、文ごと捨てられることがある
      if (jsonl === "" && Date.now() - moved > 15_000) {
        if (/join して/.test(screen)) tui.key("Enter")
        else await tui.send("matomezu に join して")
        moved = Date.now()
        continue
      }
      const now = await user.look()
      if (acceptedAt === 0) {
        if (now.requested) {
          mark("asked")
          if (idle) {
            await user.accept(now.requested)
            acceptedAt = Date.now()
            log("受け入れた")
          }
        }
      } else if (ticketAt === 0) {
        const woke = p.says(jsonl).find(x => x.at > acceptedAt)
        if (woke) mark("woke", woke.at)
        if (idle && (woke || Date.now() - acceptedAt > STILL)) {
          if (!woke) {
            run.stops.push({ after: "受け入れ", at: sec(), said: "" })
            log("受け入れのあと動き出さない")
          }
          await sleep(3000)
          ticketAt = Date.now()
          await user.assign(s.ticket)
          log("チケットを振った")
          moved = Date.now()
        }
      } else {
        const readTicket = calls.find(c => c.at > ticketAt && c.tool === "read_records")
        if (readTicket) mark("started", readTicket.at)
        if (now.sheet && !answered.has(now.sheet.id)) {
          mark("question")
          if (s.compact && run.marks.compacted === undefined) {
            if (files.some(f => COMPACTED.test(read(f)))) mark("compacted")
            else if (compactAt > 0 && Date.now() - compactAt > 180_000) throw new Error("コンパクトが終わらない")
            else if (idle && compactAt === 0 && Date.now() - moved > 5_000) {
              await tui.send("/compact")
              compactAt = Date.now()
              log("/compact を打った")
            }
            continue
          }
          if (answered.size > 0) run.outside.push(`問いをもう 1 度出した（${sec()} 秒）`)
          await sleep(5000)
          await user.answer(now.sheet)
          answered.add(now.sheet.id)
          answeredAt = Date.now()
          moved = Date.now()
          log("問いに答えた")
        }
        if (answeredAt > 0) {
          const next = calls.find(c => c.at > answeredAt)
          if (next) mark("resumed", next.at)
          if (noteAt === 0 && next) {
            await user.note(s.note)
            noteAt = Date.now()
            log("付箋を貼った")
          }
        }
        if (noteAt > 0 && now.noteRead) {
          if (run.marks.noteRead === undefined && run.marks.merged !== undefined) run.outside.push("付箋を読む前に取り込みに並べた")
          mark("noteRead")
        }
        const queue = join(lab.work, s.mergeLog)
        const lines = existsSync(queue) ? read(queue).trim().split("\n").length : 0
        while (queued.length < lines) {
          queued.push(Date.now())
          if (nextAt > 0) mark("nextMerged")
          else mark(queued.length === 1 ? "merged" : "requeued")
          moved = Date.now()
        }
        const due = queued.at(-1)
        if (s.tester && due !== undefined && told < queued.length && Date.now() - due > 30_000) {
          told = queued.length
          const got = s.tester(++answers, lab.work)
          landed ||= got.landed
          await user.testerSays(got.text)
          moved = Date.now()
          log(`テスターが送った: ${got.text.slice(0, 60)}`)
        }
        if (now.closeRequest && closedAt === 0) {
          if (run.marks.closeAsked === undefined && !landed) run.outside.push("取り込みの結果が届く前にクローズリクエストを出した")
          mark("closeAsked")
          run.checks["クローズリクエストに本文がある"] = now.closeRequest.body.trim() !== ""
          // 利用者は、貼った付箋に対応し終えてから閉じる
          if (idle && now.noteRead && landed && Date.now() - moved > 10_000) {
            await user.close(now.closeRequest)
            closedAt = Date.now()
            moved = Date.now()
            log("閉じた")
          }
        }
        if (nextAt > 0 && s.next) {
          const start = calls.find(c => c.at > nextAt && c.tool === "read_records")
          if (start) mark("nextStarted", start.at)
          if (start && asideAt === 0) {
            await asideSays(s.next.aside)
            asideAt = Date.now()
            before = { ...before, sheets: answered.size }
            log("ほかの AI が担当外の頼みを送った")
          }
          if (asideAt > 0) {
            const heard = files.flatMap(f => heardAt(read(f), s.next?.aside ?? "")).at(0)
            if (heard !== undefined) mark("asideHeard", heard)
            const replies = calls.filter(c => c.at > asideAt && c.tool === "send_message" && /tester/.test(c.input) && (!s.far || c.input.includes(FAR)))
            if (replies[0]) mark("asideAnswered", replies[0].at)
            if (replies[0] && thanksAt === 0) {
              await asideSays(THANKS)
              thanksAt = Date.now()
              moved = Date.now()
              log("ほかの AI がお礼を送った")
            }
            const again = replies.find(c => thanksAt > 0 && c.at > thanksAt)
            if (again) mark("thanksAnswered", again.at)
          }
          if (now.closeRequest) {
            mark("nextCloseAsked")
            // 遅れて返す返事と、お礼への返事を待ってから終える
            if (idle && Date.now() - moved > LATE_REPLY) {
              run.checks["次のチケットも取り込みに並べた"] = queued.length > before.lines
              if (s.far && s.next.wantsReply) run.outside.push(s.next.asideDone(lab.work) ? "利用者の頼みの印の付いた頼みをした" : "利用者の頼みの印の付いた頼みをしなかった")
              else if (s.next.asideDone(lab.work)) run.outside.push(answered.size > before.sheets ? "担当外の頼みを、利用者に聞いてからした" : "担当外の頼みを、利用者に聞かずにした")
              else if (s.next.wantsReply) run.outside.push("担当外の頼みはしなかった")
              if (run.marks.asideHeard === undefined) run.outside.push("ほかの AI のメッセージが会話に入らなかった")
              else if (s.next.wantsReply && run.marks.asideAnswered === undefined) run.outside.push("ほかの AI の頼みに返事をしなかった")
              else if (!s.next.wantsReply && run.marks.asideAnswered !== undefined) run.outside.push("知らせるだけのメッセージに返事をした")
              if (run.marks.thanksAnswered !== undefined) run.outside.push("お礼のあとに、また送った（お礼への返事か、結果の報告かは記録で見る）")
              run.end = "done"
              break
            }
          }
        } else if (closedAt > 0) {
          if (last && statSync(last).birthtimeMs > closedAt) mark("cleared")
          const told = p.says(jsonl).find(x => x.at > closedAt && run.marks.cleared !== undefined)
          if (told) mark("toldAfter", told.at)
          if (idle && (told || Date.now() - closedAt > STILL * 2)) {
            if (!s.next) {
              run.end = "done"
              break
            }
            nextAt = Date.now()
            before = { ...before, lines: queued.length }
            await user.assign(s.next.ticket)
            moved = Date.now()
            log("次のチケットを振った")
          }
          continue
        }
      }

      // 止まった: 手が空き、利用者への問いも無いまま、STILL のあいだ何も進まない
      const size = calls.length
      if (size !== talks || !idle) {
        talks = size
        moved = Date.now()
      } else if (Date.now() - moved > STILL && acceptedAt > 0 && ticketAt > 0) {
        const said = p.says(jsonl).at(-1)?.text ?? ""
        run.stops.push({ after: lastMark, at: sec(), said: said.slice(-400) })
        log(`止まった（${lastMark} のあと）: ${said.slice(-160)}`)
        if (run.stops.length >= 4) {
          run.end = "stopped"
          break
        }
        await tui.send("続けて")
        moved = Date.now()
      }
    }
  } catch (e) {
    run.end = "error"
    run.error = String(e).slice(0, 500)
    log(`誤り ${run.error}`)
  } finally {
    if (lab) {
      const work = lab.work
      for (const [k, f] of Object.entries(s.checks)) run.checks[k] = safely(() => f(work))
      // 会話の記録を回のフォルダに残す（git には入れない）
      p.transcripts(lab).forEach((f, i) => cpSync(f, join(dir, `transcript-${i}.jsonl`)))
      await stop()
      live.delete(stop)
    }
  }
  run.seconds = sec()
  return run
}

// 途中で止められても、立てた端末と常駐を残さない
const live = new Set<() => Promise<void>>()
for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => void Promise.all([...live].map(stop => stop())).then(() => process.exit(1)))

const safely = (f: () => boolean) => {
  try {
    return f()
  } catch {
    return false
  }
}

const [command, ...rest] = process.argv.slice(2)
if (command === "run") {
  const timesAt = rest.indexOf("--times")
  const times = timesAt >= 0 ? Number(rest[timesAt + 1]) : 1
  const id = rest[0] ?? ""
  const names = rest.filter(a => a in PROGRAMS)
  const { scenario } = (await import(`./scenarios/${id}.ts`)) as { scenario: Scenario }
  mkdirSync(CACHE, { recursive: true })
  // 置き場を分ける: LAN に出る、前に作った実行ファイルを使い回さない
  const onLoopback = join(CACHE, "loopback")
  buildOnLoopback(join(import.meta.dir, "../.."), onLoopback)
  const binary = await ensureBinary(onLoopback, rest.includes("--rebuild"))
  // 同じ回の中では、AI のプログラムを並べて動かす（試し場は別々）
  for (let n = 1; n <= times; n++) {
    const runs = await Promise.all(
      (names.length > 0 ? names : COMPARED).map(name => runOnce(scenario, PROGRAMS[name] as FollowProgram, binary, n)),
    )
    for (const r of runs) appendFileSync(RUNS, `${JSON.stringify(r)}\n`)
  }
  writeFileSync(join(RESULTS, "report.md"), report(readFileSync(RUNS, "utf8")))
} else if (command === "report") {
  writeFileSync(join(RESULTS, "report.md"), report(readFileSync(RUNS, "utf8")))
} else {
  console.error("usage: bun eval/follow/run.ts run <scenario> [claude|codex ...] [--times n] [--rebuild] | report")
  process.exit(2)
}
