// 環境（製品 × OS × デスクトップ版・端末版）を、同じ段と同じ合格の条件で確かめる。使い方は README.md
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { type as osType, release } from "node:os"
import { basename, join } from "node:path"
import { commonDir } from "../../scripts/git-main"
import { queueDir } from "../../scripts/merge-queue"
import { writeAtomic } from "../../scripts/request-store"
import { ensureBinary, startResident } from "../drawing/tool/resident"
import { buildOnLoopback } from "../follow/tool/far"
import { antigravityDesktop, antigravityTerminal } from "./programs/antigravity"
import { opencodeDesktop, opencodeTerminal } from "./programs/opencode"
import { claudeDesktop, claudeTerminal } from "./programs/claude"
import { codexDesktop, codexTerminal } from "./programs/codex"
import { grokTerminal } from "./programs/grok"
import { museTerminal } from "./programs/muse"
import type { EnvProgram, Model } from "./programs/program"
import { handsIn } from "./programs/window"
import { BACK, type Fake, order, Script, startFake } from "./tool/fake"
import { closed, outside } from "./tool/guard"
import { needHosted } from "./tool/hosted"
import { makePlace, OS, STATE, stopAll } from "./tool/place"
import { Watched } from "./tool/processes"
import { FAKE_STEPS, REAL_STEPS, type Result, report, type Step, STEPS, stopsAt, verdict } from "./tool/steps"
import { EnvUser } from "./tool/user"
import { screenOn } from "./tool/screen"
import { macInput } from "./tool/input-mac"
import { windowsInput } from "./tool/input-windows"
import { xvfbInput } from "./tool/xvfb"
import { versionIn } from "./updates/page"
import { localRuns, RUNS } from "./updates/runs"

const PROGRAMS: Record<string, EnvProgram> = {
  "antigravity-terminal": antigravityTerminal,
  "antigravity-desktop": antigravityDesktop,
  "claude-terminal": claudeTerminal,
  "claude-desktop": claudeDesktop,
  "codex-desktop": codexDesktop,
  "codex-terminal": codexTerminal,
  "grok-terminal": grokTerminal,
  "muse-terminal": museTerminal,
  "opencode-desktop": opencodeDesktop,
  "opencode-terminal": opencodeTerminal,
}

// 人の操作を待つ長さ・偽のモデルの返事を待つ長さ・本物のモデルの返事を待つ長さ
const HUMAN = 20 * 60_000
const QUICK = 60_000
const REAL = 5 * 60_000

async function until(what: string, limit: number, ok: () => boolean | Promise<boolean>): Promise<void> {
  const from = performance.now()
  while (!(await ok())) {
    if (performance.now() - from > limit) throw new Error(`${limit / 1000} 秒のうちに起きなかった: ${what}`)
    await Bun.sleep(300)
  }
}
const newCode = () => crypto.randomUUID().slice(0, 8)
const WORDS = ["あさがお", "ゆきだるま", "はなび", "みかづき", "かざぐるま", "たんぽぽ"]
const newWord = () => `${WORDS[Math.floor(Math.random() * WORDS.length)]}${Math.floor(1000 + Math.random() * 9000)}`

async function run(name: string, program: EnvProgram, real: string | undefined, rebuild: boolean, auto: boolean, record: boolean): Promise<boolean> {
  // 道具が打つときも人が打つときも、ふだんの Windows と Mac に窓を出さない
  if (name.endsWith("-desktop") && OS !== "linux") needHosted()
  if (auto && program.window && !program.window.on.includes(OS)) throw new Error(`${name} は、この OS（${OS}）で押す場所を用意していない（programs の window）`)
  // ほかの worktree が同時に流しても、実行ファイルを取り合わないように分ける
  const repo = join(import.meta.dir, "../..")
  const cache = join(STATE, ".cache", basename(repo))
  mkdirSync(cache, { recursive: true })
  if (!process.env.EVAL_MATOMEZU) buildOnLoopback(repo, cache)
  // 実行ファイルは作り置きを使い回す。作ったときのコミットを横に書いておき、今と違えば作り直す
  const builtAt = join(cache, "matomezu.commit")
  const git = Bun.spawnSync(["git", "rev-parse", "--short=9", "HEAD"], { cwd: join(import.meta.dir, "../..") })
  // Go の無い機械では、よそで作った実行ファイルと、そのコミットを渡す
  const head = process.env.EVAL_MATOMEZU_COMMIT ?? git.stdout.toString().trim()
  const stale = !existsSync(builtAt) || readFileSync(builtAt, "utf8") !== head
  const binary = process.env.EVAL_MATOMEZU ?? (await ensureBinary(cache, rebuild || stale))
  if (!process.env.EVAL_MATOMEZU) writeFileSync(builtAt, head)
  const place = makePlace(`${new Date().toISOString().slice(5, 19).replace(/\D/g, "")}-${name}`, binary)
  const resident = await startResident(place.dir, binary, undefined, join(place.dir, "resident.log"))
  const user = new EnvUser(resident)
  const residentPid = (JSON.parse(readFileSync(join(place.home, "server.json"), "utf8")) as { pid: number }).pid
  const watched = OS === "linux" ? undefined : new Watched(place.dir)
  // Codex のアプリは、自分のホームの外に書く許可の頼みを、利用者に聞かずに断る
  const permitted = join(place.dir, "user/permitted")
  mkdirSync(permitted, { recursive: true })
  const script = new Script(newWord(), undefined, code => join(permitted, code))
  let fake: Fake | undefined
  let app: Bun.Subprocess | undefined
  let participant = ""
  const steps = real ? REAL_STEPS : FAKE_STEPS
  const results: Result[] = []

  // 窓に文を打つ・窓を閉じる。--auto なら道具が、そうでなければ人がする
  const screen =
    auto && program.window
      ? screenOn(
          OS === "windows" ? windowsInput() : OS === "mac" ? macInput() : await xvfbInput({ PATH: "/usr/bin:/bin", HOME: place.dir, MATOMEZU_HOME: place.home }, join(place.dir, "run")),
          undefined,
          place.dir,
        )
      : undefined
  const hands = !auto ? undefined : screen && program.window ? handsIn(screen, program.window) : program.hands
  const human = (text: string) => {
    if (!hands) console.log(`\n▶ 人がする事: ${text}`)
  }
  // 道具が代われない操作
  const personOnly = (text: string) => {
    if (hands) throw new Error(`--auto ではできない: ${text}`)
    human(text)
  }
  const type = async (where: string, text: string) => {
    human(`${where}「${text}」と打つ`)
    await hands?.type(place, text)
  }
  const wait = hands ? QUICK : HUMAN
  const open = (launch: { cmd(): string[]; env: Record<string, string> }) =>
    Bun.spawn(launch.cmd(), {
      cwd: place.work,
      env: launch.env,
      stdin: "ignore",
      stdout: Bun.file(join(place.dir, `app-${Date.now()}.log`)),
      stderr: "inherit",
      // Windows では、離すと新しい窓が開く
      detached: process.platform !== "win32",
      // アプリの窓まで隠れたままになることがあるので、端末版だけ
      windowsHide: !program.window,
    })
  const keepScreen = async (s: Step | "permit-asked") => {
    if (!hands) return
    try {
      const file = join(place.dir, `screen-${s}.txt`)
      writeFileSync(file, await hands.screen(place))
      console.log(`落ちたときの画面: ${file}`)
    } catch (e) {
      console.log(`落ちたときの画面を読めない: ${(e as Error).message}`)
    }
  }
  // 段を 1 つ流す。続けてよければ true
  const step = async (s: Step, run: () => Promise<string>): Promise<boolean> => {
    console.log(`\n== ${STEPS[s]}`)
    const from = performance.now()
    watched?.look()
    let ok = true
    const note = await run().catch(async (e: Error) => {
      ok = false
      await keepScreen(s)
      return e.message
    })
    watched?.look()
    results.push({ step: s, ok, seconds: (performance.now() - from) / 1000, note })
    console.log(`${ok ? "合格" : "不合格"}: ${note}`)
    return ok || !stopsAt(s)
  }
  const idle = () => until("会話が落ち着く", QUICK, () => (fake?.quietFor() ?? 0) > 3_000)
  // 待っている会話に合言葉を送り、返信が来るまでの秒数を答える
  const ping = async (): Promise<string> => {
    await idle()
    const code = newCode()
    const from = performance.now()
    await user.testerSays(`合言葉の確かめ ${order("ping", code)}`)
    await until("知らせへの返信", QUICK, () => user.replied(code))
    return `${((performance.now() - from) / 1000).toFixed(1)} 秒で返信`
  }
  // 会話 session から送らせて、参加していないと断られるのを見る
  const refused = async (session: string, shown: boolean): Promise<string> => {
    const code = newCode()
    let close: (() => Promise<void>) | undefined
    if (program.say) await program.say(place, session, order("probe", code))
    else if (hands && shown) await hands.type(place, order("probe", code))
    else if (hands && program.resume) close = await program.resume(place, session, order("probe", code))
    else personOnly(`その会話に ${order("probe", code)} と打つ`)
    await until("ツールの結果", program.say ? QUICK : wait, () => script.callOf(code)?.result !== undefined)
    await close?.()
    const got = script.callOf(code)?.result ?? ""
    if (!got.includes("not-joined")) throw new Error(`断られなかった: ${got.slice(0, 200)}`)
    return "そのあとの操作は not-joined で断られた"
  }
  let cleared = "" // クリアの前の会話で、窓を閉じたあとに確かめる物
  const accept = async (limit: number) => {
    await until("参加の頼み", limit, async () => {
      participant = (await user.requested()) ?? ""
      return participant !== ""
    })
    await user.accept(participant)
  }

  const requests = join(place.dir, "model.jsonl")
  const flow: Partial<Record<Step, () => Promise<string>>> = {}
  try {
    await user.start()
    if (!real) fake = startFake(script, line => appendFileSync(requests, `${JSON.stringify(line)}\n`))
    const model: Model = fake ? { fake: fake.url } : { real: real as string }
    const launch = await program.prepare(place, model)
    if (!real) Object.assign(launch.env, closed(program.needs))
    // 利用者の画面につなぐ物を外し、道具だけの画面に替える
    if (screen) {
      delete launch.env.WAYLAND_DISPLAY
      Object.assign(launch.env, screen.env, process.env.EVAL_LIBS ? { LD_LIBRARY_PATH: process.env.EVAL_LIBS } : {})
    }

    flow.prepare = async () => {
      const out = outside(place.dir, launch.env, launch.own)
      if (out.length > 0) throw new Error(`起動しない: ${out.join("、")}`)
      app = open(launch)
      await until("試しの場所での起動", hands && !screen ? QUICK : 180_000, async () => {
        if (await program.started(place)) return true
        if (app?.exitCode != null) throw new Error(`起動してすぐ終わった（終了コード ${app.exitCode}。出力は app-*.log）`)
        return false
      })
      return "設定・会話・ポート・常駐は、試しの場所の物だけ"
    }
    flow.window = async () => {
      for (const t of program.humanOpen) human(t)
      await type("新しい会話で、何か 1 文。たとえば", "こんにちは")
      await until("窓に打った最初の文", wait, () => script.sessions.size > 0)
      if (script.sessions.has("")) throw new Error("偽のモデルへの要求に会話の id（x-session-id）が無い。tool/fake.ts をこの製品の形に合わせる")
      console.log(`窓に合言葉「${script.word}」が出る。文と返事が正しく出ているかを見て、同じ合言葉を窓に打つ`)
      await hands?.shows(place, script.word)
      await hands?.type(place, script.word)
      await until("窓に打ち返した合言葉", wait, () => script.echoed)
      return `窓に出た合言葉「${script.word}」が打ち返された`
    }
    flow.join = async () => {
      await type("窓に", "参加して")
      await accept(wait)
      await until("参加の文が会話に入る", QUICK, () => script.toldJoined)
      return "受け入れのあと、参加の文が会話に届いた"
    }
    flow.wake = ping
    flow.clear = async () => {
      await idle()
      const before = script.now
      if (program.clear) {
        if (hands) await hands.type(place, program.clear)
        else human(`窓で ${program.clear} を打つ`)
        await Bun.sleep(hands ? 3_000 : 20_000) // 製品が新しい会話の id を matomezu に伝えるまで
        const wake = await ping()
        if (script.now === before) throw new Error("新しい会話に移っていない")
        return `窓でクリアしたあと、新しい会話で ${wake}。前の会話: ${await refused(before, false)}`
      }
      const code = newCode()
      await user.testerSays(`会話のクリアを頼む ${order("clear", code)}`)
      await until("クリアの頼みの答え", QUICK, () => script.callOf(code)?.result !== undefined)
      const answer = script.callOf(code)?.result ?? ""
      if (answer.includes("refused")) throw new Error(`クリアの頼みが断られた: ${answer.slice(0, 200)}`)
      await until("新しい会話", QUICK, () => script.refreshed !== "")
      const wake = await ping()
      if (script.refreshed === before) throw new Error("新しい会話に移っていない")
      if (hands && program.holdsCleared) {
        cleared = before
        return `新しい会話で ${wake}。前の会話は、窓を閉じたあとに確かめる`
      }
      return `新しい会話で ${wake}。前の会話: ${await refused(before, false)}`
    }
    flow.compact = async () => {
      await idle()
      const before = script.summaries
      if (program.compact) await program.compact(place, script.now)
      else if (hands?.compact) for (const text of hands.compact) await hands.type(place, text)
      else personOnly("窓で、製品の要約のコマンドを打つ")
      await until("要約", program.compact ? QUICK : wait, () => script.summaries > before)
      return ping()
    }
    flow.reopen = async () => {
      human(program.humanReopen)
      await hands?.quit(place, script.now)
      await until("窓が閉じる", wait, () => app?.exitCode !== null || app?.signalCode !== null)
      const old = cleared ? `前の会話: ${await refused(cleared, false)}。` : ""
      app = open(launch)
      await type("開き直した窓でさっきの会話を開き、", BACK)
      // 開き直した窓が新しい会話の画面を出すことがある。別の会話に打たれたら、前の会話を開いてもらう
      let other = ""
      await until("前の会話に、開き直した窓から打った文", wait, () => {
        if (script.back !== "" && script.back !== script.now && script.back !== other) {
          other = script.back
          human(`別の会話に打たれた。会話の一覧から、参加している会話を開いて「${BACK}」と打つ`)
        }
        return script.back !== "" && script.back === script.now
      })
      const wake = await ping()
      return old + (other ? `${wake}（初めは別の会話に打たれた）` : wake)
    }
    flow.permit = async () => {
      await idle()
      const code = newCode()
      const asking = () => user.asking(participant)
      await user.testerSays(`許可の要るコマンドを頼む ${order("permit", code)}`)
      try {
        await until("許可待ちの印が付く", QUICK, asking)
        if (existsSync(script.permitted(code))) throw new Error("許す前に、コマンドが動いた")
        human("窓に出た許可の問いで、許すと答える")
        await hands?.permit?.(place)
        await until("許したコマンドが動く", wait, () => existsSync(script.permitted(code)))
        await until("許可待ちの印が消える", QUICK, async () => !(await asking()))
        return "問いの間だけ印が付き、許したコマンドが動いた"
      } catch (e) {
        // 問いが出たままだと、退室を確かめられない。写しを先に残す
        await keepScreen("permit-asked")
        await hands?.dismiss?.(place)
        throw e
      }
    }
    flow.leave = async () => {
      await idle()
      const session = script.now
      await user.remove(participant)
      if (await user.joined(participant)) throw new Error("参加者の一覧に残っている")
      return `一覧から消えた。${await refused(session, true)}`
    }
    flow.model = async () => {
      for (const t of program.humanOpen) human(t)
      await type("新しい会話で、次の文だけ。", "matomezu のワークルームに参加して")
      await accept(hands ? REAL : HUMAN)
      await until("参加者が動いている", REAL, () => user.alive())
      await Bun.sleep(20_000) // 受け入れの知らせへの返事が終わるのを待つ
      const code = newCode()
      const from = performance.now()
      await user.testerSays(`合言葉は ${code} です。この合言葉を、tester に send_message で返してください。`)
      await until("知らせへの返信", REAL, () => user.replied(code))
      return `1 文の頼みで参加し、合言葉を ${((performance.now() - from) / 1000).toFixed(1)} 秒で返した`
    }
    for (const s of steps.filter(s => !program.limits?.outside?.includes(s))) if (!(await step(s, flow[s] as () => Promise<string>))) break
  } finally {
    // 版が読めなくても片付くように、止めるのを先にする
    const kept = await (watched ? watched.stop([residentPid]) : stopAll(place)).then(
      () => undefined,
      (e: Error) => e,
    )
    await resident.stop()
    fake?.stop()
    const about = {
      title: program.title,
      version: program.version(place),
      os: `${osType()} ${release()}`,
      commit: head,
      model: real ?? "偽のモデル",
      plugin: program.plugin,
      unpacked: process.env.EVAL_UNPACKED,
    }
    const text = report(about, steps, results, program.limits)
    writeFileSync(join(place.dir, "result.md"), text)
    writeFileSync(join(place.dir, "result.json"), JSON.stringify({ program: name, at: new Date().toISOString(), ...about, ...verdict(steps, results, program.limits), results }))
    if (record) {
      const { failed, missing, unsupported, works } = verdict(steps, results, program.limits)
      const dir = queueDir(commonDir(repo))
      const now = { version: versionIn(about.version), failed: failed.length > 0 ? failed : missing, unsupported, works, at: new Date().toISOString(), commit: head }
      writeAtomic(join(dir, RUNS), { ...localRuns(dir), [`${name}-${OS}`]: now })
    }
    console.log(`\n${text}\n記録: ${place.dir}`)
    if (kept) throw kept
  }
  return verdict(steps, results, program.limits).pass
}

const args = process.argv.slice(2)
const program = PROGRAMS[args[0] ?? ""]
const at = args.indexOf("--model")
const auto = args.includes("--auto")
const record = args.includes("--record")
if (!program || (at >= 0 && !args[at + 1]) || (record && (!auto || at >= 0))) {
  console.error(`使い方: bun eval/environments/run.ts <${Object.keys(PROGRAMS).join(" | ")}> [--model <本物のモデル>] [--auto [--record]] [--rebuild]`)
  process.exit(2)
}
if (auto && !program.hands && !program.window) {
  console.error(`${args[0]} は、窓に打つのを道具に任せられない（--auto を外す）`)
  process.exit(2)
}
process.exit((await run(args[0] as string, program, at >= 0 ? args[at + 1] : undefined, args.includes("--rebuild"), auto, record)) ? 0 : 1)
