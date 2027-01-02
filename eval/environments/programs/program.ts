// 環境ごとに違う所: 起動の仕方と、有れば会話への文の送り方。ほかは run.ts が同じ順で流す
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import type { Limits } from "../tool/steps"
import type { Window } from "./window"

export interface Place {
  dir: string // この回の試しのフォルダ
  work: string // 会話のフォルダ（matomezu のリポジトリの外）
  bin: string // PATH の先頭に置く、試しの matomezu の包みのフォルダ
  home: string // 試しの常駐の保管庫フォルダ
  repo: string
}

// 使うモデル。偽のモデルなら url
export type Model = { fake: string } | { real: string }

// 偽のモデルの url。サインインの要る製品は、本物のモデルでは流さない
export const fakeUrl = (model: Model): string => {
  if ("fake" in model) return model.fake
  throw new Error("本物のモデルは、サインインが要るので道具では流さない（README の「道具の無い環境」）")
}

// 環境変数 name のフォルダ（無ければ usual）に広げた、デスクトップ版の起動する物。files は、OS ごとの配布物の中の場所
export const unpacked = (name: string, files: string[], usual = ""): string => {
  const dir = process.env[name] ?? usual
  const found = files.map(f => join(dir, f)).find(f => dir && existsSync(f))
  if (!found) throw new Error(`${name} に、公式の配布物を広げたフォルダを渡す`)
  return found
}

export interface Launch {
  cmd(): string[] // 開くたびに呼ぶ（開き直すと、前の会話を開くコマンドになる物がある）
  env: Record<string, string>
  own: string[] // 試しのフォルダの中を指さないと起動しない環境変数
}

// 人の代わりに窓を使う手（--auto）
export interface Hands {
  type(place: Place, text: string): Promise<void> // 窓に打って送る
  shows(place: Place, text: string): Promise<void> // 窓に出るまで待つ
  quit(place: Place, session: string): Promise<void> // 窓を閉じる。session は、次に開き直す会話
  permit?(place: Place): Promise<void> // 窓に出たツールの許可の問いに、許すと答える
  dismiss?(place: Place): Promise<void> // 出たままの問いを、答えずに閉じる
  compact?: string[] // 要約のために窓に順に打つ文（program.compact があれば使わない）
  screen(place: Place): Promise<string> // 今の窓の字（落ちたときに残す）
}

// どの製品にも渡す環境変数。ふだんのサインインや設定の環境変数は渡さない
export const baseEnv = (place: Place): Record<string, string> => {
  const HOME = join(place.dir, "user")
  if (process.platform !== "win32") return { ...posixEnv(place), HOME }
  const root = process.env.SystemRoot ?? "C:\\Windows"
  const system = join(root, "System32")
  // Claude Code は、フックを Git Bash で流す
  const git = Bun.which("git")
  const kept = ["SystemRoot", "SystemDrive", "ComSpec", "PATHEXT", "ProgramFiles", "ProgramData", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE"]
  return {
    ...Object.fromEntries(kept.flatMap(k => (process.env[k] ? [[k, process.env[k] as string]] : []))),
    HOME,
    USERPROFILE: HOME,
    APPDATA: join(HOME, "AppData", "Roaming"),
    LOCALAPPDATA: join(HOME, "AppData", "Local"),
    TEMP: join(place.dir, "tmp"),
    TMP: join(place.dir, "tmp"),
    TERM: "xterm-256color",
    PATH: [place.bin, system, root, join(system, "WindowsPowerShell", "v1.0"), ...(git ? [dirname(git)] : [])].join(";"),
    MATOMEZU_HOME: place.home,
  }
}
// HOME のほかに、Windows でふだんの設定の場所を指す環境変数
export const HOMES = process.platform === "win32" ? ["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP"] : ["HOME"]
// Mac のアプリは、HOME でなくこれで設定の置き場を決める
export const APP_HOMES = process.platform === "darwin" ? [...HOMES, "CFFIXED_USER_HOME"] : HOMES
export const appEnv = (env: Record<string, string>): Record<string, string> => (process.platform === "darwin" ? { ...env, CFFIXED_USER_HOME: env.HOME as string } : env)

const posixEnv = (place: Place) => ({
  USER: process.env.USER ?? "user",
  SHELL: "/bin/bash",
  LANG: "ja_JP.UTF-8",
  TERM: "xterm-256color",
  PATH: `${place.bin}:/usr/local/bin:/usr/bin:/bin`,
  MATOMEZU_HOME: place.home,
  ...(process.platform === "darwin" && process.env.TMPDIR ? { TMPDIR: process.env.TMPDIR } : {}),
})

export interface EnvProgram {
  title: string
  plugin: string // プラグインの入れ方（結果に残す）
  humanOpen: string[] // 起動してから文を打つまでに、人がする事
  humanReopen: string // 閉じて開き直すときに、人がする事
  version(place: Place): string // 起動したあとに読む
  limits?: Limits
  needs?: string[] // 偽のモデルの回でも、つなぐのを許す所（起動のときに製品が自分の部品を取る配布元）
  // 設定を試しのフォルダに書き、起動のコマンドを答える
  prepare(place: Place, model: Model): Promise<Launch>
  // 起動したか。試しの場所で動いていなければ投げる
  started(place: Place): Promise<boolean>
  hands?: Hands // 端末版の --auto の打ち方
  window?: Window // デスクトップ版の --auto の打ち方。どちらも無ければ人が窓に打つ
  // 会話 session に、窓を通さずに文を送る。退室とクリアのあとの断りを見るときだけ使う（無ければ人が窓に打つ）
  say?(place: Place, session: string, text: string): Promise<void>
  // 窓に出ていない前の会話 session を別の窓で開き直し、文を送る（say が無いときだけ使う）
  // 返すのは、その窓を閉じる関数
  resume?(place: Place, session: string, text: string): Promise<() => Promise<void>>
  // 窓に打つ、新しい会話にするコマンド。matomezu からクリアを頼めない製品だけに書く
  clear?: string
  // 窓が、クリアのあとも前の会話を開いたままにする（その間、別の窓では開けない）。前の会話は、窓を閉じてから確かめる
  holdsCleared?: true
  // 会話 session を、製品の要約の機能で要約する（無ければ人が窓で要約のコマンドを打つ）
  compact?(place: Place, session: string): Promise<void>
}
