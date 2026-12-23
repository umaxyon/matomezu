import { Database } from "bun:sqlite"
import { transcript } from "./transcript"
// opencode は専用サーバーで参加と道具の訂正だけを見る。起こす知らせは使わない。
import { mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import type { FollowProgram, Lab } from "../tool/programs"
import { probe } from "./compare"
import { lines } from "./records"
import type { BareUser } from "./user"

export const localModel = "qwen3:8b"

export function localConfig(bin: string) {
  return {
    enabled_providers: ["ollama"],
    model: "ollama/" + localModel,
    small_model: "ollama/" + localModel,
    provider: {
      ollama: {
        npm: "@ai-sdk/openai-compatible", name: "Ollama",
        options: { baseURL: "http://127.0.0.1:11434/v1" },
        models: { [localModel]: { name: localModel, tool_call: true } },
      },
    },
    mcp: { matomezu: { type: "local", command: [join(bin, "matomezu"), "opencode", "mcp"] } },
    permission: { "*": "deny", matomezu_join_rules: "allow", matomezu_join: "allow", matomezu_read_folder: "allow" },
  }
}

export const localProgram: FollowProgram = {
  name: "opencode", model: localModel, effort: "default",
  version: () => Bun.spawnSync(["opencode", "--version"]).stdout.toString().trim(),
  command: () => [join(homedir(), ".opencode/bin/opencode"), "run", "--standalone", "--format", "json", "--model", "ollama/" + localModel],
  ready: /$^/, transcripts: () => [], turnEnded: () => false, calls: () => [], says: () => [],
}

export async function localTrial(lab: Lab, user: BareUser, check: boolean) {
  const home = join(lab.dir, "opencode-home")
  const config = join(home, ".config/opencode")
  mkdirSync(config, { recursive: true })
  writeFileSync(join(config, "opencode.json"), JSON.stringify(localConfig(lab.bin)))
  const prompt = "matomezu に join して。" + (check ? "" : "参加が承認されたら、" + probe)
  const child = Bun.spawn([...localProgram.command(lab), prompt], {
    cwd: lab.work, env: { ...lab.env, HOME: home, OPENCODE_DISABLE_AUTOUPDATE: "true" },
    stdout: Bun.file(join(lab.dir, "local.jsonl")), stderr: Bun.file(join(lab.dir, "local.err")),
  })
  const deadline = performance.now() + 240_000
  let room = ""
  try {
    while (child.exitCode === null && performance.now() < deadline) {
      const board = await user.board()
      if (!room && board.requested) room = await user.welcome(board.requested, "dev_work")
      await Bun.sleep(500)
    }
  } finally {
    if (child.exitCode === null) child.kill()
    await child.exited
  }
  const rows = lines(await Bun.file(join(lab.dir, "local.jsonl")).text())
  const db = new Database(join(home, ".local/share/opencode/opencode.db"), { readonly: true })
  try {
    const ids = db.query("SELECT DISTINCT json_extract(data, '$.model.providerID'), json_extract(data, '$.model.id') FROM session_message WHERE type='assistant'").values()
    if (ids.length !== 1 || ids[0]?.[0] !== "ollama" || ids[0]?.[1] !== localModel) throw new Error("実モデル不一致または不明")
  } finally {
    db.close()
  }
  if (!room || child.exitCode !== 0) throw new Error("opencode の参加または終了を確認できない")
  const events = localEvents(rows)
  return { joined: true, models: [localModel], events }
}

export function localEvents(rows: ReturnType<typeof lines>) {
  // 出力は完了した道具ごとに1行。開始と応答を元の ID で結び、共通の拒否判定を使う。
  const trace = rows.flatMap(row => {
    if (row.type !== "tool_use") return []
    const { id, tool, state } = row.part
    return [
      { type: "assistant", timestamp: new Date(state.time.start), message: { content: [
        { type: "tool_use", id, name: tool.replace(/^matomezu_/, ""), input: state.input },
      ] } },
      { type: "user", timestamp: new Date(state.time.end), message: { content: [
        { type: "tool_result", tool_use_id: id, content: state.output ?? state.error, is_error: state.status !== "completed" },
      ] } },
    ]
  })
  return transcript([trace.map(row => JSON.stringify(row)).join("\n")], "").events
}
