// 開発用: 画面を変更のたびにビルドし直し、web/dist を Go の常駐（matomezu serve）で配る。bun scripts/dev.ts [--port <ポート>] [serve に渡す引数]
// ポートを付けなければ、.dev-home が覚えたポート（選んだことが無ければ 5300）。付けたポートは .dev-home が覚える。
// 開いたブラウザは画面 cookie を持つ必要がある（cookie が無い画面は「画面 cookie が要る」と出る）。リポジトリの中で .dev-home/matomezu open（Windows は .dev-home/matomezu.exe open）を打つと、画面 cookie を渡す URL でブラウザが開く。
// 追加プラグインを結ぶなら bun run dev --plugin <開発者プロジェクトのフォルダ>（変えたら起動し直すか、POST /api/plugins で入れ替える）。
// 常駐の matomezu 保管庫フォルダは .dev-home（利用者が使っている matomezu 保管庫フォルダに触らない）。
// HEAD が動いたら（pull・コミット・切り替え）作り直す: Go は作り直した実行ファイルが今の物と違うときだけ常駐を立て直し、package.json・bun.lock が変われば bun install、
// 画面のビルドのスクリプトが変われば画面の watch を立て直す（scripts/dev-follow.ts）。作り直せなければ今の常駐のまま続ける。コミットする前の Go の直しは、起動し直して試す
// 常駐を作れた HEAD を .dev-home/dev-head に書く（integration の常駐の --has が読む。scripts/integration-dev.ts）
// メモリの枠（scripts/mem-cap.ts）: 常駐はセッションの枠の中で起こす。起動した時と 30 秒ごとに、このリポジトリの worktree で枠の外に動く
// AI のセッションを枠へ移す（claude は SessionStart のフックで移るが、codex にはフックが無い）。
// 自分がすでに matomezu.slice の下にいる時（integration の常駐）は、どちらもしない
import { renameSync, rmSync, writeFileSync } from "node:fs"
import { DEV_HEAD, followFor, printsOf, sameBytes } from "./dev-follow"
import { goBuild as goBuildWith } from "./go-build"
import { capUsable, inSlice, selfInMatomezu } from "./mem-cap"
import { webBuild } from "./web-build"

const args = process.argv.slice(2)
const build = webBuild("web/dist", "development")
// Windows は拡張子 .exe の無い実行ファイルを起動できない
const exe = process.platform === "win32" ? ".dev-home/matomezu.exe" : ".dev-home/matomezu"
const inherit = { stdout: "inherit", stderr: "inherit" } as const
const say = (line: string) => console.log(`[dev] ${line}`)

// コミット番号を埋め込まない（埋め込むと HEAD が動くたびに中身が変わり、毎回常駐を立て直す）
const goBuild = (out: string) => goBuildWith({ out, vcs: false })
const copyFonts = async () => {
  const fonts = await Bun.spawn(["bun", "scripts/fonts.ts", "copy", "web/dist/fonts"], inherit).exited
  return fonts !== 0 ? fonts : Bun.spawn(["bun", "scripts/emoji.ts", "copy", "web/dist"], inherit).exited
}

const gitHead = () => {
  const r = Bun.spawnSync(["git", "rev-parse", "HEAD"])
  return r.exitCode === 0 ? r.stdout.toString().trim() : ""
}

// 立ち上げのビルドより前に HEAD と印を取る（ビルド中に HEAD が動けば、次の回で作り直す）
let head = gitHead()
let prints = printsOf(".")
const built = await goBuild(exe)
if (built !== 0) process.exit(built)
await Bun.spawn(build, inherit).exited
const fonts = await copyFonts()
if (fonts !== 0) process.exit(fonts)

// 自分で止めた子（立て直すため）。これ以外の子が止まったら、もう片方も止めて終わる（止まった常駐を自分で立て直さない。
// WSL のテスター（tester.ts）は常駐を止めてから立て直すので、ここで立て直すと取り合いになる）
const stopped = new WeakSet<Bun.Subprocess>()
let watch: Bun.Subprocess
let serve: Bun.Subprocess
const end = (code: number) => {
  watch.kill()
  serve.kill()
  process.exit(code)
}
const watched = (p: Bun.Subprocess) => {
  p.exited.then(code => {
    if (!stopped.has(p)) end(code)
  })
  return p
}
const startWatch = () => watched(Bun.spawn([...build, "--watch", "--no-clear-screen"], inherit))
const outside = !selfInMatomezu()
const startServe = () =>
  watched(
    Bun.spawn(
      outside
        ? inSlice([exe, "serve", "--web", "web/dist", ...args], "sessions")
        : [exe, "serve", "--web", "web/dist", ...args],
      {
        env: { ...process.env, MATOMEZU_HOME: ".dev-home" },
        ...inherit,
      },
    ),
  )
const stop = async (p: Bun.Subprocess) => {
  stopped.add(p)
  p.kill()
  await p.exited
}
watch = startWatch()
serve = startServe()
if (outside && capUsable()) {
  let adopting = false
  const adopt = async () => {
    if (adopting) return
    adopting = true
    await Bun.spawn(["bun", "scripts/mem-cap.ts", "--adopt"], inherit).exited
    adopting = false
  }
  adopt()
  setInterval(adopt, 30_000)
}
// 止められたら子も止める（子を残すと、ポートを持ったままの常駐が残る）
process.on("SIGINT", () => end(130))
process.on("SIGTERM", () => end(143))

const writeHead = (head: string) => writeFileSync(`.dev-home/${DEV_HEAD}`, `${head}\n`)

// HEAD が動いたときの作り直し。失敗しても HEAD は進めたことにする（同じ失敗を繰り返さない。古いままの常駐は、開発の版の MCP が AI に知らせる）。
// built は、常駐を作れたか（作れなければ dev-head を書かない）
async function follow(
  prints: ReturnType<typeof printsOf>,
): Promise<{ prints: ReturnType<typeof printsOf>; built: boolean }> {
  const now = printsOf(".")
  const todo = followFor(prints, now)
  if (todo.install) {
    say("package.json か bun.lock が変わったので bun install")
    if ((await Bun.spawn(["bun", "install", "--frozen-lockfile"], inherit).exited) !== 0) {
      say("bun install に失敗した。作り直しをやめ、今の常駐のまま続ける")
      return { prints: now, built: false }
    }
  }
  let built = true
  // テスターが常駐を入れ替えるときの置き場（.new）と別の名前にする
  const fresh = `${exe}.dev-follow`
  if ((await goBuild(fresh)) !== 0) {
    say("常駐の go build に失敗した。今の常駐のまま続ける")
    built = false
  } else if (sameBytes(fresh, exe)) {
    rmSync(fresh, { force: true })
  } else {
    say("常駐を作り直したので立て直す")
    // Windows は動いている実行ファイルを置き換えられないので、止めてから置き換える
    await stop(serve)
    try {
      renameSync(fresh, exe)
    } catch (e) {
      say(`作り直した常駐を置けなかった（${e instanceof Error ? e.message : String(e)}）。前の常駐を立て直す`)
    }
    serve = startServe()
  }
  if (todo.rewatch) {
    say("画面のビルドが変わったので、画面の watch を立て直す")
    await stop(watch)
    await copyFonts()
    watch = startWatch()
  }
  return { prints: now, built }
}

writeHead(head)
let following = false
setInterval(async () => {
  if (following) return
  const now = gitHead()
  if (now === "" || now === head) return
  following = true
  try {
    say(`HEAD が ${head.slice(0, 9)} から ${now.slice(0, 9)} に動いた`)
    const r = await follow(prints)
    prints = r.prints
    if (r.built) writeHead(now)
  } finally {
    head = now
    following = false
  }
}, 3000)
