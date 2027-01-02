// 端末版の製品に共通の形: matomezu の試しの場所で端末の画面に開き、道具が窓に打つ。違う所は Terminal に書く
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { answer, dismiss, howToOpen, inWindow, type Known, screenOf, shows, typeIn } from "../tool/terminal-window"
import { closed } from "../tool/guard"
import type { Limits } from "../tool/steps"
import { baseEnv, type EnvProgram, HOMES, type Launch, type Place } from "./program"

export interface Terminal {
  title: string
  plugin: string
  program(): string // 製品の実行ファイル
  command(place: Place, session?: string): string[] // 開くコマンド。session があれば、その会話を開く
  ready(screen: string): boolean // 文を待っている画面
  quit: string // 窓に打つ、閉じるコマンド
  known?: Known[]
  permit?: Known // ツールの許可の問いと、許す答え。limits にも許可待ちが無ければ、その段は対象外
  limits?: Limits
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
  let opened: string | undefined // 次に開き直す会話の id
  return {
    title: t.title,
    plugin: t.plugin,
    humanOpen: ["道具が出したコマンドを別の端末で打って、画面を開く"],
    humanReopen: `${t.quit} で閉じる。道具がもう一度開いたら、同じコマンドを打つ`,
    ...(t.clear ? { clear: t.clear } : {}),
    ...(t.holdsCleared ? { holdsCleared: true } : {}),
    ...(t.limits ? { limits: t.limits } : t.permit ? {} : { limits: { outside: ["permit"] } }),
    version: () => Bun.spawnSync([t.program(), "--version"]).stdout.toString().trim(),
    hands: {
      type: (place, text) => typeIn(socketOf(place), text, t.ready, t.known),
      shows: (place, text) => shows(socketOf(place), text),
      quit: async (place, session) => {
        opened = session
        await typeIn(socketOf(place), t.quit, t.ready)
      },
      permit: place => answer(socketOf(place), t.permit as Known),
      dismiss: place => dismiss(socketOf(place)),
      compact: t.compact ?? ["/compact"],
      // 前の会話を開いた別の窓が残っていれば、それも残す
      screen: async place => {
        const all = await Promise.allSettled([socketOf(place), join(place.dir, "t2")].map(screenOf))
        return all.flatMap(s => (s.status === "fulfilled" ? [s.value] : [])).join("\n==== 別の窓\n")
      },
    },
    started: async place => {
      try {
        const screen = await screenOf(socketOf(place))
        return t.ready(screen) || (t.known ?? []).some(k => screen.includes(k.asks))
      } catch {
        return false // 画面がまだ開いていない
      }
    },
    resume: async (place, session, text) => {
      const socket = join(place.dir, "t2")
      const other = Bun.spawn(inWindow(socket, place.work, t.command(place, session)), {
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
      const base = { ...baseEnv(place), ...closed() }
      for (const k of HOMES) mkdirSync(base[k] as string, { recursive: true })
      const run = (cmd: string[], add: Record<string, string>) => {
        const r = Bun.spawnSync(cmd, { cwd: place.work, env: { ...base, ...add }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
        if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")}: ${(r.stderr.toString() || r.stdout.toString()).trim()}`)
      }
      env = { ...base, ...t.prepare(place, model.fake, run) }
      console.log(howToOpen(socketOf(place)))
      return { cmd: () => inWindow(socketOf(place), place.work, t.command(place, opened)), env, own: [...HOMES, "MATOMEZU_HOME", ...t.own] }
    },
  }
}
