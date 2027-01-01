// matomezu の Claude Code プラグインの mod: プラグインの monitor が起動されない会話（Claude Desktop の Code タブ）で、起こす知らせを渡す。
// matomezu claude-code watch --via mod --ack=mod を会話の間だけ立て（終わったら立て直し、続かなければ話しかけのフックで AI に伝える。watch.ts）、出た 1 行（知らせ 1 つの JSON）ごとに、読み戻した知らせを $.prompt.submit してターンを始める。
// 知らせが会話に入ったかは、matomezu claude-code watch-ack で返す（利用者が中断した会話では入らない。wakes.ts）。
// asUser で送り主を名乗る包みの文を付けない。利用者の言葉でないことは、そのターンの UserPromptSubmit のフックが添える（matomezu claude-code hook prompt）。
// フックは常駐が貸した文と照らすので、submit からフックが着くまでに常駐が起動し直したときと、常駐に届かないときは、包みも添え書きも無い入力になる
// どの会話を起こすか・知らせの文は matomezu が決める。ここは行を読み戻して渡し、入ったかを返すだけ
// ターンの終わりには matomezu claude-code refresh-due で、このターンの AI がリフレッシュリクエストを受けさせたかを訊き、受けさせていれば、そのやり方で:
// 会話のクリアなら、会話を空にし（/clear。ターンが待っている hook の中からは打てないので、turn.complete から打つ）、常駐が渡した文を知らせと同じく asUser で打つ。
// 会話のコンパクトなら、$.session.compact で会話を要約して続ける（文は打たない。参加を伝える文は、そのあとの SessionStart のフックが渡し直す）。
// 利用者が中断したターンの終わりには訊かない（中断した会話には文が入らず、空になったまま止まる。次のターンの終わりに訊く）。
// その文は常駐が貸した文として覚えるので、そのターンも利用者の話には数えない。打つ文は matomezu が決める。
// その前に matomezu claude-code reload-due で、この会話が読み込んだプラグインを今読み直すかを訊き、読み直すなら /reload-plugins を打つ（フック・この mod・MCP が新しい版になる。
// 話しかけのフックの --reloadable が、この mod が読み直すと名乗る）。読み直すかは matomezu が決める。
// リフレッシュリクエストのどのやり方ができるかは、話しかけのフックの --refresh が名乗る。
// ツールの使用の許可の問いに利用者が答えて許したら、そのツールが動き出す前に常駐に知らせる（鳥の許可待ちの印を下ろす。answers.ts）
// matomezu を開くボタンも出す（open-choice.tsx）
import type { Hook, Register } from "claude-code"
import { Answers, type Asked, answeredInput } from "./answers"
import { drawOpenChoice, learnOpenChoice, settleOpenRow } from "./open-choice"
import { type Ports, readWake, Wakes } from "./wakes"
import { Watch } from "./watch"

const WATCH = ["matomezu", "claude-code", "watch", "--via", "mod", "--ack=mod"]
const WATCH_ACK = ["matomezu", "claude-code", "watch-ack"]
const REFRESH_FAILED = ["matomezu", "claude-code", "refresh-failed"]
const REFRESH_DUE = ["matomezu", "claude-code", "refresh-due", "--json", "--session"]
const RELOAD_DUE = ["matomezu", "claude-code", "reload-due", "--session"]
const ANSWERED = ["matomezu", "claude-code", "hook", "context-use"]

// RUN_HEARD は、tool.run で聞くツール。tool.run を聞くと、そのツールの裏に回す動き（Web の取得・検索）などが切れるので、Web の取得・検索は聞かない
// （出どころ: Claude Code 2.1.345 の mod の API の型の tool.run の注意書き）。この 2 つの許可待ちの印は、ツールが終わると下りる
const RUN_HEARD = /^(?!(WebFetch|WebSearch)$)/

export const register: Register = on => {
  const wakes = new Wakes()
  const answers = new Answers()
  const watch = new Watch()
  let onTerminal = false
  drawOpenChoice(on)
  on("session.start", async ($, e, next) => {
    const started = await next(e)
    // 対話の会話（端末）はプラグインの monitor が起こす。matomezu を開くボタンも出さない
    onTerminal = e.isInteractive
    if (onTerminal) return started
    void learnOpenChoice($)
    const env = await $.process.hookEnv()
    const ports: Ports = {
      submit: text => $.prompt.submit({ text, asUser: true }),
      ack: async (lent, result) => {
        const argv = [...WATCH_ACK, `--line=${lent.line}`, `--id=${lent.id}`, `--result=${result}`]
        return (await $.process.run(argv, { env })).exitCode === 0
      },
      wait: ms => $.clock.sleep(ms),
    }
    void watch.run({
      spawn: () => $.process.spawn({ argv: WATCH, env }),
      line: line => {
        const wake = readWake(line)
        if (typeof wake === "string") void ports.submit(wake)
        else if (wake) wakes.take(wake, ports)
      },
      wait: ports.wait,
      now: Date.now,
    })
    return started
  })
  // 立て直しても watch が続かない訳を、話しかけのフック（matomezu claude-code hook prompt）の入力に足す。AI に伝える文は matomezu が決める
  on("classic.UserPromptSubmit", async (_, e, next) => {
    const failed = watch.failed(e.session_id, Date.now())
    if (failed === undefined) return next(e)
    const answer = await next({ ...e, matomezu_watch_failed: failed })
    watch.answered(e.session_id, failed, answer.additionalContext ?? [])
    return answer
  })
  // 会話のクリアは覚えた値（鳥を出すか）を消すのに、session.start は来ない（出どころ: Claude Code 2.1.358 の mod の API の型）。訊き直さないと、次のターンの終わりまで鳥が出ない
  on("classic.SessionStart", async ($, e, next) => {
    const started = await next(e)
    if (e.source === "clear" && !onTerminal) void learnOpenChoice($)
    return started
  })
  on("turn.start", async ($, e, next) => {
    // サブエージェントのターンは見ない
    if (e.agentId === undefined) {
      wakes.turnStarted(e.text)
      void settleOpenRow($)
    }
    return next(e)
  })
  on("command.run", async (_, e, next) => {
    const ran = await next(e)
    // /clear などのコマンドは、ターンを始めずに中断を解く。まだ中断したままなら、知らせはもう一度捨てられて待つだけ
    wakes.returnDropped()
    return ran
  })
  on("tool.check", async (_, e, next) => {
    const verdict = await next(e)
    answers.checked(e.tool_use_id, verdict.decision, { tool: e.tool, input: e.input, agentId: e.agentId })
    return verdict
  })
  on("tool.run", { tool: RUN_HEARD }, async ($, e, next) => {
    const call = answers.ran(e.tool_use_id)
    // 知らせるのを待たずに動かす
    if (call) void tellAnswered($, call)
    return next(e)
  })
  on("turn.complete", async ($, e, next) => {
    const done = await next(e)
    // サブエージェントのターンは見ない
    if (e.agentId !== undefined) return done
    answers.forget()
    const aborted = e.reason === "aborted"
    if (!aborted) wakes.returnDropped()
    if (!onTerminal) void learnOpenChoice($)
    void (async () => {
      await reloadIfDue($)
      if (!aborted) await refreshIfDue($)
    })()
    return done
  })
}

// tellAnswered は、許可の問いに利用者が答えて呼び出し call を許したことを常駐に知らせる（常駐に届かないときは何もしない）
async function tellAnswered($: Parameters<Hook<"tool.run">>[0], call: Asked) {
  try {
    const input = answeredInput(await $.session.id(), await transcriptOf($), call)
    await $.process.run(ANSWERED, { env: await $.process.hookEnv(), stdin: input })
  } catch {
    // 常駐に届かない
  }
}

// transcriptOf は、この会話の記録のパス（読めなければ空。答えた知らせは、記録が無くても送る）
async function transcriptOf($: Parameters<Hook<"tool.run">>[0]): Promise<string> {
  try {
    return (await $.session.info()).transcriptPath
  } catch {
    return ""
  }
}

// reloadIfDue は、この会話が読み込んだプラグインを今読み直すと matomezu が答えれば（reload の 1 行）、/reload-plugins を打つ。
// 常駐に届かない・読み直さないときは何もしない
async function reloadIfDue($: Parameters<Hook<"turn.complete">>[0]) {
  try {
    const session = await $.session.id()
    const ran = await $.process.run([...RELOAD_DUE, session], { env: await $.process.hookEnv() })
    if (ran.exitCode !== 0 || ran.stdout.trim() !== "reload") return
    await $.command.run({ command: "reload-plugins" })
  } catch {
    // 常駐に届かない・読み直せない
  }
}

// refreshIfDue は、このターンで AI がリフレッシュリクエストを受けさせていれば、そのやり方で、会話を空にして常駐が渡した文（matomezu: で始まる）を打つか、
// 会話のコンパクトをする。常駐に届かない・頼みが無いときは何もしない
async function refreshIfDue($: Parameters<Hook<"turn.complete">>[0]) {
  try {
    const session = await $.session.id()
    const ran = await $.process.run([...REFRESH_DUE, session], { env: await $.process.hookEnv() })
    const due = readRefreshDue(ran.exitCode === 0 ? ran.stdout.trim() : "")
    if (due.mode === "compact") {
      // 出どころ: Claude Code 2.1.345 の mod の API の型（$.session.compact: /compact と同じで、ターンの間でだけ動く）。
      // この mod は typecheck から外れているので、無い版で動くかは手で確かめる項目の表に任せる
      await $.session.compact()
    } else if (due.mode === "clear" && due.text !== "") {
      try {
        await $.command.run({ command: "clear" })
        await $.prompt.submit({ text: due.text, asUser: true })
      } catch {
        // クリアのあとに会話の id が替わっていても、頼みを受けた会話の id で返す
        await $.process.run([...REFRESH_FAILED, `--session=${session}`], { env: await $.process.hookEnv() })
      }
    }
  } catch {
    // 常駐に届かない・空にできない・要約できない
  }
}

// readRefreshDue は、refresh-due が出した 1 行を読む（--json の {mode, text}。--json を知らない古い matomezu は、会話のクリアの文だけを出す。空なら頼み無し）
function readRefreshDue(line: string): { mode: string; text: string } {
  if (line === "") return { mode: "", text: "" }
  if (!line.startsWith("{")) return { mode: "clear", text: line }
  const got = JSON.parse(line) as { mode?: unknown; text?: unknown }
  return { mode: typeof got.mode === "string" ? got.mode : "", text: typeof got.text === "string" ? got.text : "" }
}
