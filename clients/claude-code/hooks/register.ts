// matomezu の Claude Code プラグインの mod: プラグインの monitor が起動されない会話（Claude Desktop の Code タブ）で、起こす知らせを渡す。
// matomezu claude-code watch --via mod を会話の間だけ立て、出た 1 行（知らせ 1 つを JSON の文字列にした物）ごとに、読み戻した知らせを $.prompt.submit してターンを始める。
// asUser で送り主を名乗る包みの文を付けない。利用者の言葉でないことは、そのターンの UserPromptSubmit のフックが添える（matomezu claude-code hook prompt）。
// フックは常駐が貸した文と照らすので、submit からフックが着くまでに常駐が起動し直したときと、常駐に届かないときは、包みも添え書きも無い入力になる
// どの会話を起こすか・知らせの文は matomezu が決める。ここは行を読み戻して渡すだけ
// ターンの終わりには matomezu claude-code refresh-due で、このターンの AI がリフレッシュリクエストを受けさせたかを訊き、受けさせていれば
// 会話を空にし（/clear。ターンが待っている hook の中からは打てないので、turn.complete から打つ）、常駐が渡した文を知らせと同じく asUser で打つ。
// その文は常駐が貸した文として覚えるので、そのターンも利用者の話には数えない。打つ文は matomezu が決める。
// その前に matomezu claude-code reload-due で、この会話が読み込んだプラグインを今読み直すかを訊き、読み直すなら /reload-plugins を打つ（フック・この mod・MCP が新しい版になる。
// 話しかけのフックの --reloadable が、この mod が読み直すと名乗る）。読み直すかは matomezu が決める
import type { Hook, Register } from "claude-code"

const WATCH = ["matomezu", "claude-code", "watch", "--via", "mod"]
const REFRESH_DUE = ["matomezu", "claude-code", "refresh-due", "--session"]
const RELOAD_DUE = ["matomezu", "claude-code", "reload-due", "--session"]

export const register: Register = on => {
  on("session.start", async ($, e, next) => {
    const started = await next(e)
    // 対話の会話はプラグインの monitor が起こす
    if (e.isInteractive) return started
    const env = await $.process.hookEnv()
    void (async () => {
      let rest = ""
      for await (const piece of $.process.spawn({ argv: WATCH, env })) {
        if (!("stream" in piece) || piece.stream !== "stdout") continue
        rest += piece.text
        for (let i = rest.indexOf("\n"); i >= 0; i = rest.indexOf("\n")) {
          const line = rest.slice(0, i).trim()
          rest = rest.slice(i + 1)
          const text = notice(line)
          if (text) void $.prompt.submit({ text, asUser: true })
        }
      }
    })()
    return started
  })
  on("turn.complete", async ($, e, next) => {
    const done = await next(e)
    // サブエージェントのターンは見ない
    if (e.agentId === undefined)
      void (async () => {
        await reloadIfDue($)
        await refreshIfDue($)
      })()
    return done
  })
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

// refreshIfDue は、このターンで AI がリフレッシュリクエストを受けさせていれば、会話を空にし、常駐が渡した文（matomezu: で始まる）を打つ。
// 常駐に届かない・頼みが無いときは何もしない
async function refreshIfDue($: Parameters<Hook<"turn.complete">>[0]) {
  try {
    const session = await $.session.id()
    const ran = await $.process.run([...REFRESH_DUE, session], { env: await $.process.hookEnv() })
    const text = ran.exitCode === 0 ? ran.stdout.trim() : ""
    if (text === "") return
    await $.command.run({ command: "clear" })
    await $.prompt.submit({ text, asUser: true })
  } catch {
    // 常駐に届かない・空にできない
  }
}

// notice は、watch の 1 行を知らせに読み戻す（JSON の文字列でなければ、読めない行として捨てる）
function notice(line: string): string {
  try {
    const text: unknown = JSON.parse(line)
    return typeof text === "string" ? text.trim() : ""
  } catch {
    return ""
  }
}
