// 描き方の指針を比べる道具の、試しの常駐: 開発版（ビルドタグ e2e）の実行ファイルを、別の保管庫フォルダで立てる。
// いつもの常駐・開発の常駐の保管庫フォルダには触らない。止めるのは自分が立てた pid だけ

import { type ChildProcess, spawn } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import type { Resident } from "./programs"
import { goBuild } from "../../../scripts/go-build"
import { copyPluginFiles, webBuild } from "../../../scripts/web-build"


// 実行ファイルを作る（rebuild で作り直す）
export async function ensureBinary(cache: string, rebuild: boolean): Promise<string> {
  const out = resolve(cache, "matomezu")
  if (rebuild || !existsSync(out)) {
    mkdirSync(cache, { recursive: true })
    const code = await goBuild({ out, tags: ["e2e"] })
    if (code !== 0) throw new Error(`go build に失敗した（${code}）`)
  }
  return out
}

// 画面を作る（本番向けのビルドと文字と絵文字。e2e の画面と同じ作り方。rebuild で作り直す）
export async function ensureScreen(cache: string, rebuild: boolean): Promise<string> {
  const out = resolve(cache, "screen")
  if (rebuild || !existsSync(join(out, "index.html"))) {
    const run = async (cmd: string[]) => {
      const code = await Bun.spawn(cmd, { stdout: "inherit", stderr: "inherit" }).exited
      if (code !== 0) throw new Error(`画面を作れなかった（${cmd.join(" ")}: ${code}）`)
    }
    await run(webBuild(out, "production"))
    copyPluginFiles(out)
    await run(["bun", "scripts/fonts.ts", "copy", join(out, "fonts")])
    await run(["bun", "scripts/emoji.ts", "copy", out])
  }
  return out
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// 試しの常駐を立て、利用者として動く画面 cookie を取る。screen を渡せば画面つきで（無ければ空の画面のフォルダで）。常駐の標準エラーは log のファイルに足す（パイプで受けると、読む者がいないので、溜まったところで常駐が止まる）
export async function startResident(
  root: string,
  binary: string,
  screen?: string,
  log = resolve(root, ".cache", "resident.log"),
): Promise<Resident> {
  const home = resolve(root, ".home")
  const cache = resolve(root, ".cache")
  const web = screen ?? join(cache, "web")
  mkdirSync(home, { recursive: true })
  mkdirSync(web, { recursive: true })
  const guidesFile = join(cache, "guides.json")
  writeFileSync(guidesFile, "{}")
  // AI が show を呼んでも利用者のブラウザが開かないように、ブラウザを開くコマンドを失敗するだけの物で前に置く
  const noBrowser = join(cache, "no-browser")
  mkdirSync(noBrowser, { recursive: true })
  for (const name of ["wslview", "rundll32.exe", "xdg-open", "open"]) {
    writeFileSync(join(noBrowser, name), "#!/bin/sh\nexit 1\n")
    chmodSync(join(noBrowser, name), 0o755)
  }
  const serve: ChildProcess = spawn(binary, ["serve", "--port", "0", "--web", web], {
    env: {
      ...process.env,
      PATH: `${noBrowser}:${process.env.PATH ?? ""}`,
      MATOMEZU_HOME: home,
      MATOMEZU_DEV_GUIDES: guidesFile,
    },
    stdio: ["ignore", "ignore", openSync(log, "a")],
  })
  const deadline = Date.now() + 60_000
  for (;;) {
    if (serve.exitCode !== null)
      throw new Error(`試しの常駐が止まった（${serve.exitCode}）。同じ保管庫フォルダで別の常駐が動いていないか`)
    if (Date.now() > deadline) throw new Error("試しの常駐が 60 秒で立たなかった")
    const file = join(home, "server.json")
    if (existsSync(file)) {
      const s = JSON.parse(readFileSync(file, "utf8")) as { url: string; token: string; pid: number }
      if (s.pid === serve.pid) {
        const url = s.url.replace(/\/$/, "")
        const ok = await fetch(`${url}/api/ping`, { headers: { Authorization: `Bearer ${s.token}` } }).then(
          r => r.ok,
          () => false,
        )
        if (ok) {
          return {
            url,
            token: s.token,
            home,
            guidesFile,
            binary,
            cookie: await screenCookie(url),
            stop: async () => {
              serve.kill()
              for (let i = 0; i < 50 && serve.exitCode === null; i++) await sleep(100)
              if (serve.exitCode === null) serve.kill("SIGKILL")
            },
          }
        }
      }
    }
    await sleep(100)
  }
}

// 画面 cookie（e2e のビルドのテストの用意の口でコードをもらい、本物の /cookie で受け取る）
async function screenCookie(url: string): Promise<string> {
  const made = await fetch(`${url}/api/cookie-code-for-test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  })
  if (!made.ok) throw new Error(`cookie-code-for-test: ${made.status}`)
  const { code } = (await made.json()) as { code: string }
  const got = await fetch(`${url}/cookie?code=${code}`, { redirect: "manual" })
  const cookie = (got.headers.get("set-cookie") ?? "").split(";")[0]
  if (!cookie) throw new Error("画面 cookie を受け取れなかった")
  return cookie
}

// 画面のコード付きの URL（利用者がブラウザで試しの常駐の画面を開く）
export async function screenURL(r: Resident): Promise<string> {
  const made = await fetch(`${r.url}/api/cookie-code-for-test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  })
  const { code } = (await made.json()) as { code: string }
  return `${r.url}/cookie?code=${code}`
}

// 利用者としてアクションを行う
export async function userPerform<R = Record<string, unknown>>(
  r: Resident,
  action: string,
  args: object,
  on?: object,
): Promise<R> {
  const res = await fetch(`${r.url}/api/perform`, {
    method: "POST",
    headers: { Cookie: r.cookie, Origin: r.url, "Content-Type": "application/json" },
    body: JSON.stringify({ actions: [{ action, args, ...(on ? { on } : {}) }] }),
  })
  const got = (await res.json()) as { ok: boolean; reason?: string; result?: R; results?: R[] }
  if (!got.ok) throw new Error(`${action}: ${JSON.stringify(got).slice(0, 800)}`)
  return (got.result ?? got.results?.[0]) as R
}

// 画面のデータ（レコードなど）
export async function userData(r: Resident): Promise<{ records: unknown }> {
  const res = await fetch(`${r.url}/api/data`, { headers: { Cookie: r.cookie, Origin: r.url } })
  return (await res.json()) as { records: unknown }
}

// エンドポイント(MCP)で読む（参加していなくても読める物）
export async function aiGet<T>(r: Resident, path: string): Promise<T> {
  const res = await fetch(`${r.url}${path}`, { headers: { Authorization: `Bearer ${r.token}` } })
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return (await res.json()) as T
}

// 開発用の再参加の承認（rejoin_pass.go）: ワークルーム workroom の続きを link で頼んだ join を、画面を通さずに受け入れる
export async function passRejoin(r: Resident, workroom: string, link: string): Promise<void> {
  const res = await fetch(`${r.url}/api/dev/rejoin-pass`, {
    method: "POST",
    headers: { Authorization: `Bearer ${r.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ workroom, link }),
  })
  if (!res.ok) throw new Error(`rejoin-pass: ${res.status} ${await res.text()}`)
}

// 差し替えの指針を書く（actions のたびに読まれる）
export function writeGuides(r: Resident, guides: object): void {
  writeFileSync(r.guidesFile, JSON.stringify(guides))
}
