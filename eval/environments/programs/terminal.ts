// 端末版の製品に共通の形: matomezu の試しの場所で tmux の中に開き、道具が窓に打つ。違う所は Terminal に書く
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { inTmux, type Known, screenOf, shows, typeIn } from "../tool/tmux"
import { baseEnv, type EnvProgram, type Launch, type Place } from "./program"

export interface Terminal {
  title: string
  plugin: string
  program(): string // 製品の実行ファイル
  command(place: Place, session?: string): string // 開くシェルの 1 行。session があれば、その会話を開く
  ready(screen: string): boolean // 文を待っている画面
  quit: string // 窓に打つ、閉じるコマンド
  known?: Known[]
  compact?: string[] // 要約のために窓に順に打つ文。無ければ /compact だけ
  clear?: string // EnvProgram の clear
  holdsCleared?: true
  own: string[] // HOME と MATOMEZU_HOME のほかに、試しのフォルダの中を指す環境変数
  // 設定とプラグインを試しのフォルダに置き、足す環境変数を答える。run は、その環境変数を付けて、会話のフォルダで流す
  prepare(place: Place, url: string, run: (cmd: string[], add: Record<string, string>) => void): Record<string, string>
}

export function inTerminal(t: Terminal): EnvProgram {
  let env: Record<string, string> = {}
  const socketOf = (place: Place) => join(place.dir, "t")
  const opened = (place: Place) => join(place.dir, "opened") // 次に開き直す会話の id
  return {
    title: t.title,
    plugin: t.plugin,
    humanOpen: ["道具が出した tmux のコマンドを別の端末で打って、画面を開く"],
    humanReopen: `${t.quit} で閉じる。道具がもう一度開いたら、同じ tmux のコマンドを打つ`,
    ...(t.clear ? { clear: t.clear } : {}),
    ...(t.holdsCleared ? { holdsCleared: true } : {}),
    version: () => Bun.spawnSync([t.program(), "--version"]).stdout.toString().trim(),
    hands: {
      type: (place, text) => typeIn(socketOf(place), text, t.ready, t.known),
      shows: (place, text) => shows(socketOf(place), text),
      quit: async (place, session) => {
        writeFileSync(opened(place), session)
        await typeIn(socketOf(place), t.quit, t.ready)
      },
      compact: t.compact ?? ["/compact"],
      // 前の会話を開いた別の窓が残っていれば、それも残す
      screen: place =>
        [socketOf(place), join(place.dir, "t2")].flatMap(s => {
          try {
            return [screenOf(s)]
          } catch {
            return []
          }
        }).join("\n==== 別の窓\n"),
    },
    started: async place => {
      try {
        const screen = screenOf(socketOf(place))
        return t.ready(screen) || (t.known ?? []).some(k => screen.includes(k.asks))
      } catch {
        return false // 画面がまだ開いていない
      }
    },
    resume: async (place, session, text) => {
      const socket = join(place.dir, "t2")
      const other = Bun.spawn(inTmux(socket, place.work, t.command(place, session)), {
        cwd: place.work,
        env,
        stdio: ["ignore", "ignore", "ignore"],
      })
      other.unref()
      await typeIn(socket, text, t.ready, t.known)
      return async () => {
        await typeIn(socket, t.quit, t.ready)
        await other.exited
      }
    },
    prepare: async (place, model): Promise<Launch> => {
      if (!("fake" in model)) throw new Error("本物のモデルは、サインインが要るので道具では流さない（README の「道具の無い環境」）")
      const base = baseEnv(place)
      mkdirSync(base.HOME as string, { recursive: true })
      const run = (cmd: string[], add: Record<string, string>) => {
        const r = Bun.spawnSync(cmd, { cwd: place.work, env: { ...base, ...add }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
        if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")}: ${(r.stderr.toString() || r.stdout.toString()).trim()}`)
      }
      env = { ...base, ...t.prepare(place, model.fake, run) }
      console.log(`画面を開くコマンド: tmux -S ${socketOf(place)} attach`)
      const open = `if [ -s ${opened(place)} ]; then exec ${t.command(place, `"$(cat ${opened(place)})"`)}; else exec ${t.command(place)}; fi`
      return { cmd: inTmux(socketOf(place), place.work, open), env, own: ["HOME", "MATOMEZU_HOME", ...t.own] }
    },
  }
}
