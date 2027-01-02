// 小さな試し（M-1118）: GitHub の Windows と Mac の機械で、窓に打てるか・デスクトップ版が試しの場所で起動するかを、落ちても止まらずに全部見る。
//   bun eval/environments/trial/probe.ts <置く所> <input か、アプリの id>   待ちが長いので、機械を分けて同時に流す
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, relative, resolve } from "node:path"
import { baseEnv, type Place } from "../programs/program"
import { closed } from "../tool/guard"
import { needHosted } from "../tool/hosted"
import type { Input, Picture } from "../tool/input"
import { macAllows, macInput } from "../tool/input-mac"
import { windowsInput } from "../tool/input-windows"
import { download } from "../updates/check"
import { TARGETS } from "../updates/targets"

needHosted()
const what = process.argv[3] ?? "input"
const out = resolve(process.argv[2] ?? "out")
mkdirSync(out, { recursive: true })
const WIN = process.platform === "win32"
const ROOT = resolve(process.env.EVAL_ENVIRONMENTS_STATE ?? join(out, "../s"))

const found: { name: string; ok: boolean; seconds: number; got: unknown }[] = []
async function look<T>(name: string, run: () => T | Promise<T>): Promise<T | undefined> {
  const from = performance.now()
  let ok = true
  let value: T | undefined
  let got: unknown
  try {
    got = value = await run()
  } catch (e) {
    ok = false
    got = String(e).slice(0, 1500)
  }
  found.push({ name, ok, seconds: Math.round((performance.now() - from) / 100) / 10, got: got ?? null })
  console.log(`${ok ? "○" : "×"} ${name}: ${JSON.stringify(got)?.slice(0, 600)}`)
  writeFileSync(join(out, "found.json"), JSON.stringify(found, null, 1))
  return value
}

const sh = (cmd: string[], limit = 60_000): string => {
  const r = Bun.spawnSync(cmd, { stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: limit })
  if (r.exitCode !== 0) throw new Error(`${cmd[0]} が ${r.exitCode ?? "時間切れ"}: ${r.stderr.toString().slice(0, 800)}`)
  return r.stdout.toString().trim()
}
const posh = (script: string, limit?: number) => sh(["powershell", "-NoProfile", "-NonInteractive", "-Command", `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`], limit)
const osa = (script: string, limit?: number) => sh(["/usr/bin/osascript", "-e", script], limit)

const changed = (a: Picture, b: Picture) => a.gray.reduce((n, v, i) => n + (Math.abs(v - (b.gray[i] ?? 0)) > 24 ? 1 : 0), 0)
const windows = () =>
  WIN
    ? posh("Get-Process | ? { $_.MainWindowHandle -ne 0 } | % { $_.ProcessName + ' | ' + $_.MainWindowTitle }").split(/\r?\n/)
    : osa('tell application "System Events" to get name of every process whose visible is true').split(", ")
// 画面に出ている物の名前（アクセシビリティの口）
const TREE = `Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();' -Name U -Namespace W
$e=[System.Windows.Automation.AutomationElement]::FromHandle([W.U]::GetForegroundWindow())
$w=$e.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
'count ' + $w.Count
$w | ? { $_.Current.Name } | select -First 80 | % { $r=$_.Current.BoundingRectangle; $_.Current.ControlType.ProgrammaticName + ' | ' + $_.Current.Name + ' | ' + $r.X + ',' + $r.Y + ',' + $r.Width + ',' + $r.Height }`
const MAC_TREE = `tell application "System Events"
set p to first process whose frontmost is true
try
set value of attribute "AXManualAccessibility" of p to true
end try
delay 2
set out to (name of p) & linefeed
repeat with w in windows of p
set out to out & "window " & (name of w) & " " & (position of w as text) & " " & (size of w as text) & linefeed
repeat with e in (entire contents of w)
try
set out to out & (role of e) & " | " & (description of e) & " | " & (name of e) & linefeed
end try
end repeat
end repeat
return out
end tell`
const tree = () => (WIN ? posh(TREE, 60_000) : osa(MAC_TREE, 60_000)).split(/\r?\n/).slice(0, 90)
const outward = () =>
  WIN
    ? posh("Get-NetTCPConnection -State Established,SynSent -EA SilentlyContinue | ? { $_.RemoteAddress -notmatch '^(127\\.|::1)' } | % { (Get-Process -Id $_.OwningProcess -EA SilentlyContinue).ProcessName + ' ' + $_.RemoteAddress + ':' + $_.RemotePort } | sort -Unique").split(/\r?\n/)
    : sh(["bash", "-c", "lsof -nP -iTCP -sTCP:ESTABLISHED,SYN_SENT 2>/dev/null | awk 'NR>1{print $1,$9}' | grep -v '127.0.0.1\\|\\[::1\\]' | sort -u || true"]).split("\n")

// dir の中の物を、深さ depth まで
function names(dir: string, depth: number, from = dir): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const at = join(dir, e.name)
    let more: string[] = []
    if (e.isDirectory() && depth > 1)
      try {
        more = names(at, depth - 1, from)
      } catch {
        // 読めない所は飛ばす
      }
    return [relative(from, at), ...more]
  })
}
const HOME = homedir()
const KEPT = WIN ? ["AppData/Roaming", "AppData/Local", ".claude", ".config", ".local/share"] : ["Library/Application Support", "Library/Preferences", "Library/Caches", ".claude", ".config", ".local/share", ".codex"]
const machine = () => new Set(KEPT.flatMap(k => names(join(HOME, k), 2).map(n => `${k}/${n}`)))

// ---- 画面と入力 ----
await look("OS", () => (WIN ? posh("(Get-CimInstance Win32_OperatingSystem).Caption + ' ' + [Environment]::OSVersion.Version + ' ' + (Get-Culture).Name + ' ' + (Get-UICulture).Name") : sh(["bash", "-c", "sw_vers -productVersion; defaults read -g AppleLanguages | tr -d '\\n'"])))
if (!WIN) await look("この道具への OS の許し", macAllows)
if (WIN) await look("画面を大きくする", () => posh("Set-DisplayResolution -Width 1920 -Height 1080 -Force; 'ok'"))
await Bun.sleep(3_000)
const input = await look("入力の部品を開く", () => {
  const i: Input = WIN ? windowsInput() : macInput()
  Object.defineProperty(i, "toJSON", { value: () => i.size() })
  return i
})
if (!input) process.exit(0)
await look("画面の大きさと、絵の大きさ", () => {
  const p = input.picture()
  return { size: input.size(), picture: [p.w, p.h], dark: p.gray.every(v => v === 0) }
})
await look("初めの画面", () => input.save(join(out, "0-start.png")))
await look("初めに出ている窓", windows)

const LINE = "abc XYZ 123 参加して。「あさがお」"
if (what === "input") await look("OS の付けた編集の窓に打ち、保存した中身が同じ", async () => {
  const file = join(out, "typed.txt")
  writeFileSync(file, "")
  const app = WIN ? Bun.spawn(["notepad.exe", file]) : Bun.spawn(["open", "-a", "TextEdit", file])
  await Bun.sleep(8_000)
  const before = input.picture()
  await input.type(LINE)
  await Bun.sleep(500)
  const after = input.picture()
  input.save(join(out, "1-typed.png"))
  if (WIN) posh("Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^s')")
  else osa('tell application "System Events" to keystroke "s" using command down')
  await Bun.sleep(2_000)
  const got = readFileSync(file, "utf8").replace(/^\uFEFF/, "").trim()
  input.save(join(out, "2-saved.png"))
  if (WIN) app.kill()
  else sh(["pkill", "-x", "TextEdit"])
  if (got !== LINE) throw new Error(`保存した中身が違う: ${JSON.stringify(got)}（動いた画素 ${changed(before, after)}）`)
  return { moved: changed(before, after) }
})

// ---- アプリ ----
interface App {
  id: string
  url?: string
  exe(dir: string, file: string): string // 広げて、起動する物を答える
  env?(dir: string): Record<string, string>
}
const find = (dir: string, glob: string) => {
  const hit = [...new Bun.Glob(glob).scanSync({ cwd: dir, onlyFiles: false })].sort((a, b) => a.length - b.length)[0]
  if (!hit) throw new Error(`${glob} が無い: ${names(dir, 2).slice(0, 30).join(" ")}`)
  return join(dir, hit)
}
const OC = "https://github.com/anomalyco/opencode/releases/latest/download"
const unpack = (dir: string, file: string) => (WIN ? sh([join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), "-xf", file, "-C", dir], 300_000) : sh(["/usr/bin/ditto", "-x", "-k", file, dir], 300_000))
const xdg = (dir: string) => Object.fromEntries(["CONFIG", "STATE", "DATA", "CACHE"].map(k => [`XDG_${k}_HOME`, join(dir, "xdg", k.toLowerCase())]))
const macApp = (dir: string, file: string) => {
  unpack(dir, file)
  return find(dir, "*.app/Contents/MacOS/*")
}
const APPS: App[] = WIN
  ? [
      {
        id: "opencode-desktop-windows",
        url: `${OC}/opencode-desktop-win-x64.exe`,
        exe: (dir, file) => {
          const to = join(dir, "app")
          console.log(sh([file, "--silent", "--dir", to], 300_000))
          return find(to, "**/opencode*.exe")
        },
        env: xdg,
      },
      {
        id: "claude-desktop-windows",
        exe: (dir, file) => {
          unpack(dir, file)
          return find(dir, "lib/net45/claude.exe")
        },
      },
    ]
  : [
      { id: "opencode-desktop-mac", url: `${OC}/opencode-desktop-mac-arm64.zip`, exe: macApp, env: xdg },
      { id: "claude-desktop-mac", exe: macApp },
      { id: "codex-desktop-mac", exe: macApp, env: dir => ({ CODEX_HOME: join(dir, "codex"), CODEX_ELECTRON_USER_DATA_PATH: join(dir, "codex-data") }) },
    ]

const stop = (pid: number, dir: string) => {
  if (WIN) Bun.spawnSync(["taskkill", "/F", "/T", "/PID", String(pid)])
  else Bun.spawnSync(["pkill", "-9", "-f", dir])
}

for (const app of APPS.filter(a => a.id === what)) {
  const dist = join(ROOT, app.id)
  mkdirSync(dist, { recursive: true })
  const exe = await look(`${app.id}: 取って広げる`, async () => {
    const url = app.url ?? (await TARGETS.find(t => t.id === app.id)?.release())?.url
    if (!url) throw new Error("URL が無い")
    const file = join(ROOT, `${app.id}${/\.\w+$/.exec(new URL(url).pathname)?.[0] ?? ""}`)
    await download(url, file)
    return app.exe(dist, file)
  })
  if (!exe) continue
  // split: ホームを試しの場所に替える（窓を隠す印は通しと同じ）。machine: 機械のホームのまま
  for (const way of ["split", "machine"] as const) {
    const name = `${app.id}/${way}`
    const dir = join(ROOT, `${app.id.split("-")[0]}-${way}`)
    const place: Place = { dir, work: join(dir, "work"), bin: join(dir, "bin"), home: join(dir, ".home"), repo: resolve(import.meta.dir, "../../..") }
    const base = baseEnv(place)
    const env: Record<string, string> =
      way === "split"
        ? { ...base, ...(WIN ? {} : { CFFIXED_USER_HOME: base.HOME as string }), ...app.env?.(dir) }
        : { ...base, ...Object.fromEntries(["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP"].flatMap(k => (process.env[k] ? [[k, process.env[k] as string]] : []))) }
    if (way === "machine" && !env.HOME) env.HOME = HOME
    for (const d of [place.work, place.bin, place.home, ...(way === "split" ? [env.HOME, env.APPDATA, env.LOCALAPPDATA, env.TEMP] : [])]) if (d) mkdirSync(d, { recursive: true })
    const before = machine()
    const shot = (n: string) => input.save(join(out, `${app.id}-${way}-${n}.png`))
    const log = join(out, `${app.id}-${way}.log`)
    const p = await look(`${name}: 起動する`, () => {
      const child = Bun.spawn([exe], { cwd: place.work, env: { ...env, ...closed(app.id.startsWith("claude") ? ["downloads.claude.ai"] : []) }, stdin: "ignore", stdout: Bun.file(log), stderr: Bun.file(`${log}2`), windowsHide: way === "split", detached: !WIN })
      return Object.assign(child, { toJSON: () => child.pid })
    })
    if (!p) continue
    for (const s of [8, 25]) {
      await Bun.sleep(s === 8 ? 8_000 : 17_000)
      await look(`${name}: ${s} 秒の画面`, () => shot(String(s)))
    }
    await look(`${name}: 道具の子として残っている`, () => ({ exitCode: p.exitCode, signal: p.signalCode }))
    await look(`${name}: 出ている窓`, windows)
    await look(`${name}: 画面の物の名前`, tree)
    await look(`${name}: 外とのつながり`, outward)
    await look(`${name}: 試しの場所に書いた物`, () => names(dir, 5).filter(n => !/Cache|blob_storage|GPUCache/.test(n)).slice(0, 120))
    await look(`${name}: 機械のホームに書いた物`, () => [...machine()].filter(n => !before.has(n)).slice(0, 60))
    stop(p.pid, dist)
    await Bun.sleep(3_000)
  }
}
