// 見に行く AI のプログラムと、そこで探す名前。人が直す一覧。
// 名前は、matomezu のコードが頼っている口・項目・画面の字のうち、動くと分かっている版の配布物で見つかった物だけを書く
// （見つからない名前は、壊れているとは限らない。例: Codex の「? for shortcuts」）。どの製品にも在りそうな短い名前は、消えても気づけないので書かない。
// 名前が matomezu のコードに今も在るかは test/eval/updates.test.ts が確かめる
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { deb, embedded, nested, type Opener, plain, seven, tgz, zst } from "./open"

export type Os = "linux" | "windows" | "mac"
export interface Release {
  version: string
  url?: string // 無ければ、配布物を取る口が無い
}
export interface Depends {
  file: string // 名前を使っている matomezu のコード
  names: string[]
}
export interface Target {
  id: string
  ai: string
  ui: "terminal" | "desktop"
  os: Os
  ahead?: true // 先行版
  release: () => Promise<Release>
  open?: Opener // 無ければ版だけを見る
  why?: string // 版だけを見る理由
  depends: Depends[]
  // matomezu が動きを確かめた版だけで働く所があるとき、その版（リポジトリの根から読む）
  known?: (repo: string) => string
}

// 1 回の見回りの中では、同じ所を 1 度だけ読む
const texts = new Map<string, Promise<string>>()
function text(url: string): Promise<string> {
  const had = texts.get(url)
  if (had) return had
  const token = url.startsWith("https://api.github.com/") ? process.env.GITHUB_TOKEN : undefined
  const got = fetch(url, {
    signal: AbortSignal.timeout(60_000),
    ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
  }).then(r => {
    if (!r.ok) throw new Error(`${url}: ${r.status}`)
    return r.text()
  })
  texts.set(url, got)
  return got
}
const json = async (url: string) => JSON.parse(await text(url))

function need(value: string | undefined, what: string): string {
  if (!value) throw new Error(`${what}が読めない`)
  return value
}

const NPM = "https://registry.npmjs.org"

const claudeCode = (platform: string) => async (): Promise<Release> => {
  const { latest } = await json(`${NPM}/-/package/@anthropic-ai/claude-code/dist-tags`)
  const version = need(latest, "Claude Code の版")
  const name = `claude-code-${platform}`
  return { version, url: `${NPM}/@anthropic-ai/${name}/-/${name}-${version}.tgz` }
}

const codex =
  (platform: string, tag = "latest") =>
  async (): Promise<Release> => {
    const tags = await json(`${NPM}/-/package/@openai/codex/dist-tags`)
    const version = need(tags[tag], `Codex の ${tag} の版`)
    return { version, url: `${NPM}/@openai/codex/-/codex-${version}-${platform}.tgz` }
  }

const github = (repo: string, asset: string) => async (): Promise<Release> => {
  const r = await json(`https://api.github.com/repos/${repo}/releases/latest`)
  const url = r.assets.find((a: { name: string }) => a.name === asset)?.browser_download_url
  return { version: need(r.tag_name, `${repo} の版`), url: need(url, `${repo} の ${asset}`) }
}

const grokCli = (platform: string) => async (): Promise<Release> => {
  const version = (await text("https://x.ai/cli/stable")).trim()
  if (!/^\d+(\.\d+)+/.test(version)) throw new Error("Grok の版が読めない")
  return { version, url: `https://x.ai/cli/grok-${version}-${platform}.zst` }
}

const grokApp =
  (platform: string, key = "downloadUrl") =>
  async (): Promise<Release> => {
    const r = await json(`https://api2.cursor.sh/updates/api/download/stable/${platform}/cursor`)
    return { version: need(r.version, "Grok のアプリの版"), url: need(r[key], "Grok のアプリの配布物") }
  }

const muse = (artifact: string) => async (): Promise<Release> => {
  const r = await json("https://api.meta.ai/muse-code/channels/muse-stable")
  const manifest = await json(need(r.manifest_url, "Muse Code の配布の一覧"))
  return { version: need(r.version, "Muse Code の版"), url: need(manifest.artifacts[artifact]?.url, artifact) }
}

const antigravityApp = (tail: string) => async (): Promise<Release> => {
  const page = await text("https://antigravity.google/download")
  const at = page.match(new RegExp(`https://[^" ]*/antigravity-hub/([0-9.]+)-[0-9]+/${tail.replaceAll(".", "\\.")}`))
  return { version: need(at?.[1], "Antigravity のアプリの版"), url: need(at?.[0], tail) }
}

// apt の置き場。版が並ぶときは一番新しい物
const apt = (root: string, name: string) => async (): Promise<Release> => {
  const list = (await text(`${root}/dists/stable/main/binary-amd64/Packages`)).split(/\n\n+/)
  const field = (entry: string, key: string) => entry.match(new RegExp(`^${key}: (.+)$`, "m"))?.[1]
  const found = list
    .filter(e => field(e, "Package") === name)
    .map(e => ({ version: need(field(e, "Version"), `${name} の版`), file: need(field(e, "Filename"), `${name} の配布物`) }))
    .sort((a, b) => a.version.localeCompare(b.version, "en", { numeric: true }))
    .at(-1)
  return { version: need(found?.version, `${name} の版`), url: `${root}/${found?.file}` }
}

const CLAUDE_APP = "https://downloads.claude.ai/releases"
const claudeMac = async (): Promise<Release> => {
  const r = await json(`${CLAUDE_APP}/darwin/universal/RELEASES.json`)
  const now = r.releases.find((x: { version: string }) => x.version === r.currentRelease)
  return { version: need(now?.version, "Claude のアプリの版"), url: need(now?.updateTo?.url, "Claude のアプリの配布物") }
}
const claudeWindows = async (): Promise<Release> => {
  const files = [...(await text(`${CLAUDE_APP}/win32/x64/RELEASES`)).matchAll(/\S+-([0-9.]+)-full\.nupkg/g)]
  const last = files.at(-1)
  return { version: need(last?.[1], "Claude のアプリの版"), url: `${CLAUDE_APP}/win32/x64/${last?.[0]}` }
}

const CODEX_APP = "https://persistent.oaistatic.com/codex-app-prod"
const codexMac = async (): Promise<Release> => {
  // 先頭の item が一番新しい
  const feed = await text(`${CODEX_APP}/appcast.xml`)
  const version = feed.match(/<sparkle:shortVersionString>([^<]+)</)?.[1]
  return { version: need(version, "Codex のアプリの版"), url: need(feed.match(/url="([^"]+\.zip)"/)?.[1], "Codex のアプリの配布物") }
}
// OpenAI の releaseVersion は Mac と同じ番号。Windows で人が確かめるのは Store のパッケージの版
type StoreSku = { Sku: { Properties: { Packages: { PackageFullName: string }[] } } }
export function codexStoreVersion(skus: StoreSku[]): string {
  const versions = new Set<string>()
  for (const { Sku } of skus) {
    for (const { PackageFullName } of Sku.Properties.Packages) {
      const version = PackageFullName.match(/^OpenAI\.Codex_(\d+\.\d+\.\d+\.\d+)_x64__2p2nqsd0c76g0$/)?.[1]
      if (version) versions.add(version)
    }
  }
  if (versions.size > 1) throw new Error("Microsoft Store の Codex の版が複数ある")
  return need([...versions][0], "Microsoft Store の Codex の版")
}
const codexWindows = async (): Promise<Release> => {
  const url = "https://displaycatalog.mp.microsoft.com/v7.0/products/9PLM9XGG6VKS?market=JP&languages=ja-jp"
  const version = codexStoreVersion((await json(url)).Product.DisplaySkuAvailabilities)
  // OpenAI が直に配る同じパッケージ。版は応答のヘッダーにある。Store と違う間は、別の版を流さないように url を答えない
  const msix = `${CODEX_APP}/ChatGPT-x64.msix`
  const direct = await fetch(msix, { method: "HEAD", signal: AbortSignal.timeout(30_000) }).then(
    a => (a.ok ? a.headers.get("x-ms-meta-package_version") : null),
    () => null,
  )
  return direct === version ? { version, url: msix } : { version }
}

// ---- 名前 ----

const CLAUDE_BROWSER: Depends = {
  file: "clients/claude-code/program/pane.go",
  names: ["browser_batch", "preview_start", "read_console_messages", "tabs_context"],
}
const CLAUDE_THREAD: Depends = { file: "clients/claude-code/program/chat_thread.go", names: ["hostSessionId"] }
const CLAUDE_TERMINAL: Depends[] = [
  CLAUDE_THREAD,
  {
    file: "clients/claude-code/program/context.go",
    names: [
      "isSidechain",
      "cache_creation_input_tokens",
      "compact_boundary",
      "No response requested.",
      "autoCompactWindow",
      "autoCompactEnabled",
      "modelSettings",
      "DISABLE_AUTO_COMPACT",
      "CLAUDE_CONFIG_DIR",
    ],
  },
  {
    file: "clients/claude-code/hooks/hooks.json",
    names: ["PostToolUseFailure", "PermissionRequest", "PermissionDenied", "PostModelSwitch", "UserPromptSubmit"],
  },
  {
    file: "clients/claude-code/hooks/register.ts",
    names: ["session.start", "turn.complete", "tool.run", "hookEnv", "isInteractive", "asUser"],
  },
]

const CODEX_QUEUE: Depends = {
  file: "clients/codex/program/queue.go",
  names: ["thread/queue/add", "thread/queue/delete", "thread/queue/list", "turn_aborted"],
}
const CODEX: Depends[] = [
  CODEX_QUEUE,
  {
    file: "clients/codex/deliver/deliver.go",
    names: ["thread/loaded/list", "thread/name/set", "thread/read", "hooks/list", "app-server-control", "toolOutput"],
  },
  {
    file: "clients/codex/program/hooktrust.go",
    names: ["trusted_hash", "trustStatus", "currentHash", "reloadUserConfig", "mergeStrategy"],
  },
  { file: "clients/codex/program/plugin.go", names: ["config/value/write"] },
  { file: "clients/codex/program/allow.go", names: ["default_tools_approval_mode"] },
  { file: "clients/codex/program/reopen_in_run.go", names: ["turn_trigger", "turn_attribution", "session_meta"] },
  {
    file: "clients/codex/program/context.go",
    names: ["token_count", "last_token_usage", "model_context_window", "model_auto_compact_token_limit_scope"],
  },
  { file: "clients/codex/hooks/hooks.json", names: ["PostCompact", "PermissionRequest", "UserPromptSubmit"] },
  { file: "clients/codex/program/run.go", names: ["request_permissions"] },
  { file: "clients/codex/program/turn_settings.go", names: ["approval_policy", "granular"] },
]
const CODEX_TERMINAL: Depends[] = [
  ...CODEX,
  {
    file: "clients/codex/program/run.go",
    names: [
      "Approval requested: ",
      "Approval requested by ",
      "Codex wants to edit ",
      "is disabled while a task is in progress",
      "no-daemon",
    ],
  },
]

const OPENCODE: Depends[] = [
  {
    file: "clients/opencode/names.ts",
    names: ["session.execution.succeeded", "session.execution.failed", "session.execution.interrupted"],
  },
  { file: "clients/opencode/matomezu.ts", names: ["session.step.started", "session.step.ended"] },
  { file: "clients/opencode/index.ts", names: ["execute.after"] },
  { file: "clients/opencode/tui.ts", names: ["server.connected"] },
  { file: "clients/opencode/server/server.go", names: ["SessionNotFoundError", "/api/session", "service.json"] },
]
const OPENCODE_DESKTOP: Depends[] = [
  ...OPENCODE,
  { file: "clients/opencode/gui/init.ts", names: ["defineWindow", "GetService"] },
]

const ANTIGRAVITY: Depends[] = [
  { file: "clients/antigravity/hooks.json", names: ["PreInvocation", "PostToolUse", "SessionStart"] },
  { file: "clients/antigravity/program/program.go", names: ["injectSteps"] },
  { file: "clients/antigravity/program/allow.go", names: ["globalPermissionGrants", "userSettings"] },
]
const ANTIGRAVITY_TERMINAL: Depends[] = [
  ...ANTIGRAVITY,
  { file: "clients/antigravity/program/run.go", names: ["? for shortcuts"] },
]
const ANTIGRAVITY_DESKTOP: Depends[] = [
  ...ANTIGRAVITY,
  {
    file: "clients/antigravity/program/sidecar.go",
    names: ["ANTIGRAVITY_AGENTAPI_EXE", "ANTIGRAVITY_LS_ADDRESS", "ANTIGRAVITY_CSRF_TOKEN", "ANTIGRAVITY_LS_VERSION"],
  },
  { file: "clients/antigravity/deliver/deliver.go", names: ["get-conversation-metadata"] },
  {
    file: "clients/antigravity/hub/rpc.go",
    names: [
      "exa.language_server_pb.LanguageServerService",
      "GetCascadeTrajectorySteps",
      "SendUserCascadeMessage",
      "product.v1.ConversationService",
      "CreateConversation",
      "x-antigravity-csrf-token",
      "RUN_STATE_IDLE",
      "RUN_STATE_RUNNING",
      "RUN_STATE_CANCELLING",
      "requestedInteraction",
    ],
  },
  { file: "clients/antigravity/hub/permission.go", names: ["CORTEX_STEP_STATUS_WAITING", "CORTEX_STEP_STATUS_CANCELED"] },
  {
    file: "clients/antigravity/hub/compact.go",
    names: ["CORTEX_STEP_TYPE_CHECKPOINT", "SLASH_COMMAND_TYPE_SYSTEM", "argumentValues"],
  },
]

const GROK_TERMINAL: Depends[] = [
  {
    file: "clients/grok/program/run.go",
    names: [":select", "no-leader", "Compacting…", "Esc close", "Esc back", "/session-info", "/release-notes", "/compact-mode"],
  },
  {
    file: "clients/grok/program/context.go",
    names: ["updates.jsonl", "signals.json", "compaction_checkpoint", "auto_compact_completed", "turn_completed"],
  },
  { file: "clients/grok/program/program.go", names: ["GROK_PLUGIN_ROOT", "GROK_WORKSPACE_ROOT", "installed-plugins"] },
  {
    file: "clients/grok/hooks/hooks.json",
    names: ["PostToolUseFailure", "PostCompact", "StopFailure", "StopCancelled", "SubagentStart"],
  },
]
const GROK_DESKTOP: Depends[] = [
  {
    file: "clients/grok/desktop/daemon.go",
    names: [
      "agent.v1.AgentHostService",
      "SetSessionTitle",
      "AttachSession",
      "AGENT_HOST_SESSION_STATUS_IDLE",
      "AGENT_HOST_SESSION_STATUS_RUNNING",
      "userMessageAction",
      "requestContextDecoration",
      "hostFiresTurnHooks",
      "queuedTurnIds",
      "lastEventId",
      "summaryCompleted",
      "userMessageAppended",
      "turnSettled",
      "historyRevision",
      "daemon.json",
      "cursorVersion",
    ],
  },
  {
    file: "clients/grok/desktop/allow.go",
    names: ["run-modes.json", "mcpAllowlist", "mcpToolsProtection", "yolo_with_sandbox", "smart_auto_with_sandbox", "approvalMode", "grok-agents"],
  },
  { file: "clients/grok/desktop/autoreview.go", names: ["hosted-account.json"] },
  {
    file: "clients/grok/desktop/refresh.go",
    names: [
      "ListQueuedTurns",
      "CancelQueuedTurn",
      "AGENT_HOST_TURN_OUTCOME_COMPLETED",
      "AGENT_HOST_HISTORY_CHANGE_CAUSE_REWRITE",
      "summarizeAction",
      "baseHistory",
    ],
  },
  {
    file: "clients/grok/desktop/context.go",
    names: ["agentHost:sessionManifest", "agentKv:blob:", "latestRootBlobIdHex", "session.sqlite", "cursorDiskKV"],
  },
  { file: "clients/grok/desktop/hooksfile.go", names: ["beforeSubmitPrompt", "preToolUse", "postToolUse"] },
]

const MUSE: Depends[] = [
  {
    file: "clients/muse/program/approval.go",
    names: ["approval-policy.json", "local_persistent", "tool_action", "Always allow this MCP tool"],
  },
  { file: "clients/muse/program/program.go", names: ["MUSE_SESSION_ID"] },
  { file: "clients/muse/program/hook.go", names: ["session_message", "submit_reminder_decision", "PreLLMCall"] },
  { file: "clients/muse/program/run.go", names: ["can't run while a turn is active"] },
]
// Windows と Mac の Muse は会話間の送信を断るので、matomezu は使わない（M-1013・M-1012）
const MUSE_SEND: Depends = { file: "clients/muse/program/program.go", names: ["session-message", "target_gone"] }
const museKnown = (repo: string) =>
  need(
    readFileSync(join(repo, "clients/muse/program/approval.go"), "utf8").match(
      /approvalVersion\s*=\s*"[^"(]*\(([^)]+)\)"/,
    )?.[1],
    "approval.go の approvalVersion",
  )

// ---- 見に行く所 ----

const CLAUDE_FILES = ["app.asar", "ion-dist.asar"]
// Code タブの起動のされ方。これで Desktop と見分けて、知らせの届け方を選ぶ
const CLAUDE_ENTRYPOINT: Depends = { file: "clients/claude-code/program/program.go", names: ["claude-desktop-3p"] }
const claudeDesktop = [CLAUDE_BROWSER, CLAUDE_THREAD, CLAUDE_ENTRYPOINT]
const GROK_FILES = ["daemon.cjs", "engine.cjs", "workbench.*.main.js"]
const inTar = (files: string[]) => files.map(f => `*/${f}`)

export const TARGETS: Target[] = [
  ...(
    [
      ["linux", "linux-x64", "package/claude"],
      ["windows", "win32-x64", "package/claude.exe"],
      ["mac", "darwin-arm64", "package/claude"],
    ] as const
  ).map(
    ([os, platform, file]): Target => ({
      id: `claude-terminal-${os}`,
      ai: "Claude",
      ui: "terminal",
      os,
      release: claudeCode(platform),
      open: tgz(file),
      depends: CLAUDE_TERMINAL,
    }),
  ),
  { id: "claude-desktop-linux", ai: "Claude", ui: "desktop", os: "linux", release: apt("https://downloads.claude.ai/claude-desktop/apt/stable", "claude-desktop"), open: deb(...inTar(CLAUDE_FILES)), depends: claudeDesktop },
  { id: "claude-desktop-windows", ai: "Claude", ui: "desktop", os: "windows", release: claudeWindows, open: seven(...CLAUDE_FILES), depends: claudeDesktop },
  { id: "claude-desktop-mac", ai: "Claude", ui: "desktop", os: "mac", release: claudeMac, open: seven(...CLAUDE_FILES), depends: claudeDesktop },
  ...(
    [
      ["linux", "linux-x64", "*/bin/codex"],
      ["windows", "win32-x64", "*/bin/codex.exe"],
      ["mac", "darwin-arm64", "*/bin/codex"],
    ] as const
  ).map(
    ([os, platform, file]): Target => ({
      id: `codex-terminal-${os}`,
      ai: "Codex",
      ui: "terminal",
      os,
      release: codex(platform),
      open: tgz(file),
      depends: CODEX_TERMINAL,
    }),
  ),
  { id: "codex-terminal-linux-alpha", ai: "Codex", ui: "terminal", os: "linux", ahead: true, release: codex("linux-x64", "alpha"), open: tgz("*/bin/codex"), depends: CODEX_TERMINAL },
  { id: "codex-desktop-linux", ai: "Codex", ui: "desktop", os: "linux", release: apt(`${CODEX_APP}/linux/deb`, "chatgpt"), open: deb("*/app.asar", "*/codex"), depends: CODEX },
  { id: "codex-desktop-mac", ai: "Codex", ui: "desktop", os: "mac", release: codexMac, open: seven("app.asar", "codex"), depends: CODEX },
  { id: "codex-desktop-windows", ai: "Codex", ui: "desktop", os: "windows", release: codexWindows, why: "中の名前は、Linux と Mac の配布物で見ている", depends: [] },
  ...(
    [
      ["linux", "opencode-linux-x64.tar.gz", tgz("opencode")],
      ["windows", "opencode-windows-x64.zip", seven("opencode.exe")],
      ["mac", "opencode-darwin-arm64.zip", seven("opencode")],
    ] as const
  ).map(
    ([os, asset, open]): Target => ({
      id: `opencode-terminal-${os}`,
      ai: "OpenCode",
      ui: "terminal",
      os,
      release: github("anomalyco/opencode", asset),
      open,
      depends: OPENCODE,
    }),
  ),
  ...(
    [
      ["linux", "opencode-desktop-linux-amd64.deb", deb("*/opencode-cli", "./usr/bin/opencode")],
      ["windows", "opencode-desktop-win-x64.exe", embedded("opencode-cli.exe", "opencode-desktop.dll")],
      ["mac", "opencode-desktop-mac-arm64.zip", seven("opencode-cli", "OpenCode")],
    ] as const
  ).map(
    ([os, asset, open]): Target => ({
      id: `opencode-desktop-${os}`,
      ai: "OpenCode",
      ui: "desktop",
      os,
      release: github("anomalyco/opencode", asset),
      open,
      depends: OPENCODE_DESKTOP,
    }),
  ),
  ...(
    [
      ["linux", "agy_cli_linux_x64.tar.gz", tgz("antigravity")],
      ["windows", "agy_cli_windows_x64.zip", seven("antigravity.exe")],
      ["mac", "agy_cli_mac_arm64.tar.gz", tgz("antigravity")],
    ] as const
  ).map(
    ([os, asset, open]): Target => ({
      id: `antigravity-terminal-${os}`,
      ai: "Antigravity",
      ui: "terminal",
      os,
      release: github("google-antigravity/antigravity-cli", asset),
      open,
      depends: ANTIGRAVITY_TERMINAL,
    }),
  ),
  ...(
    [
      ["linux", "linux-x64/Antigravity.tar.gz", tgz(...inTar(["language_server", "app.asar"]))],
      ["windows", "windows-x64/Antigravity-x64.exe", nested("app-64.7z", "language_server.exe", "app.asar")],
      ["mac", "darwin-arm/Antigravity.dmg", seven("language_server", "app.asar")],
    ] as const
  ).map(
    ([os, tail, open]): Target => ({
      id: `antigravity-desktop-${os}`,
      ai: "Antigravity",
      ui: "desktop",
      os,
      release: antigravityApp(tail),
      open,
      depends: ANTIGRAVITY_DESKTOP,
    }),
  ),
  ...(
    [
      ["linux", "linux-x86_64"],
      ["windows", "windows-x86_64.exe"],
      ["mac", "macos-aarch64"],
    ] as const
  ).map(
    ([os, platform]): Target => ({
      id: `grok-terminal-${os}`,
      ai: "Grok",
      ui: "terminal",
      os,
      release: grokCli(platform),
      open: zst,
      depends: GROK_TERMINAL,
    }),
  ),
  { id: "grok-desktop-linux", ai: "Grok", ui: "desktop", os: "linux", release: grokApp("linux-x64", "debUrl"), open: deb(...inTar(GROK_FILES)), depends: GROK_DESKTOP },
  { id: "grok-desktop-mac", ai: "Grok", ui: "desktop", os: "mac", release: grokApp("darwin-arm64"), open: seven(...GROK_FILES), depends: GROK_DESKTOP },
  { id: "grok-desktop-windows", ai: "Grok", ui: "desktop", os: "windows", release: grokApp("win32-x64"), why: "インストーラ（Inno Setup 6.4）を開ける道具が無い", depends: [] },
  ...(
    [
      ["linux", "x86_linux", museKnown],
      ["windows", "x86_windows", undefined],
      ["mac", "aarch64_macos", undefined],
    ] as const
  ).map(
    ([os, artifact, known]): Target => ({
      id: `muse-terminal-${os}`,
      ai: "Muse Code",
      ui: "terminal",
      os,
      release: muse(artifact),
      open: plain,
      depends: os === "linux" ? [...MUSE, MUSE_SEND] : MUSE,
      ...(known ? { known } : {}),
    }),
  ),
]
