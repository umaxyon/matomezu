// Antigravity の端末版（matomezu run の中）。Google のサインインの代わりに、公式の企業向けの口（Enterprise Gateway）の環境変数で偽のモデルにつなぐ
import { cpSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { entrance } from "../tool/place"
import { inTerminal } from "./terminal"

const program = () => process.env.EVAL_AGY ?? Bun.which("agy") ?? "agy"
// 偽のモデルが呼ぶツール。matomezu plugin install antigravity が利用者に訊いて書く許可と同じ形
const TOOLS = ["join", "send_message", "perform", "list_workrooms"]

export const antigravityTerminal = inTerminal({
  title: "Antigravity 端末版",
  plugin: "リポジトリの clients/antigravity の写しを agy plugin install で入れた（npm からの導入は確かめていない）。Enterprise Gateway の形で、Google のサインインは確かめていない",
  program,
  command: (_, session) => ["matomezu", "run", "antigravity", ...(session ? ["--conversation", session] : [])],
  ready: screen => screen.trimEnd().split("\n").at(-1)?.trimStart().startsWith("? for shortcuts") ?? false,
  quit: "/exit",
  known: [
    { asks: "Choose your color scheme", key: "\r" },
    // 利用規約の画面。使い捨てのホームでは道具が進めてよいと、ユーザーが決めた（2027-01-03）
    { asks: "Terms of Service & Data Use", key: "\r" },
    // 会話のフォルダは、道具が作った空のフォルダ
    { asks: "Do you trust the contents of this project?", key: "\r" },
  ],
  own: [],
  prepare: (place, url, run) => {
    entrance(place.bin, "agy", realpathSync(program()))
    const plugin = join(place.dir, "plugin")
    cpSync(join(place.repo, "clients/antigravity"), plugin, { recursive: true })
    const env = {
      AGY_LLM_GATEWAY_URL: new URL(url).origin,
      AGY_LLM_GATEWAY_API_KEY: "fake",
      AGY_LLM_GATEWAY_WIRE_PROTOCOL: "openai",
      AGY_LLM_GATEWAY_MODELS: "fake",
    }
    run([program(), "plugin", "install", plugin], env)
    const file = join(place.dir, "user/.gemini/config/config.json")
    const config = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}
    config.userSettings = { ...config.userSettings, globalPermissionGrants: { allow: TOOLS.map(t => `mcp(matomezu_matomezu/${t})`) } }
    writeFileSync(file, JSON.stringify(config, null, 2))
    return env
  },
})
