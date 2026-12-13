// 本体の実行ファイル（./cmd/matomezu）を作る go build。リリース（npm-pack.ts）・開発の常駐（dev.ts）・テスター（main-rebuild.ts の rebuild）・e2e（e2e-build.ts）が使う。
// go build の前に、同梱プラグイン（bundled-plugins の下のフォルダ）を pack-plugin で zip にまとめ、埋め込む所（internal/bundled/zips）に置く（中身が同じなら書かない。フォルダの無くなった zip は消す）。
// cgo を使わない（CGO_ENABLED=0）。作る先の OS と CPU は goos・goarch（無ければ環境の GOOS・GOARCH か、go の既定）。
// 作る先が Mac なら、署名の識別子を matomezu に付け直す（cmd/macsign。規約「構造とクレート」の「常駐の入口とホストどうしのやり取り」）。付け直せなければビルドの失敗にする
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const MAC_IDENTIFIER = "matomezu"

export type GoBuild = {
  out: string
  tags?: string[]
  ldflags?: string
  /** -trimpath を付ける（リリース） */
  trimpath?: boolean
  /** false でコミット番号を埋め込まない（-buildvcs=false） */
  vcs?: boolean
  goos?: string
  goarch?: string
  /** go build を流すフォルダ（無ければ今のフォルダ） */
  cwd?: string
  /** ignore で go の出力を見せない */
  stdio?: "inherit" | "ignore"
}

const goBuildArgs = (o: GoBuild) => [
  "go",
  "build",
  ...(o.trimpath ? ["-trimpath"] : []),
  ...(o.vcs === false ? ["-buildvcs=false"] : []),
  ...(o.tags && o.tags.length > 0 ? ["-tags", o.tags.join(",")] : []),
  ...(o.ldflags ? ["-ldflags", o.ldflags] : []),
  "-o",
  o.out,
  "./cmd/matomezu",
]

const goBuildEnv = (o: GoBuild): Record<string, string> => ({
  CGO_ENABLED: "0",
  ...(o.goos ? { GOOS: o.goos } : {}),
  ...(o.goarch ? { GOARCH: o.goarch } : {}),
})

/** 付け直しの道具を流すコマンド。道具はこの機械の上で動くので、作る先の GOOS・GOARCH を渡さない */
const macSignArgs = (out: string) => ["go", "run", "./cmd/macsign", "-id", MAC_IDENTIFIER, out]

const hostEnv = () => {
  const { GOOS: _goos, GOARCH: _goarch, ...env } = process.env
  return env
}

/** 作る先の OS（goos、環境の GOOS、go の既定の順） */
const targetOS = async (o: GoBuild): Promise<string> => {
  const env = { ...process.env, ...goBuildEnv(o) }
  const proc = Bun.spawn(["go", "env", "GOOS"], { cwd: o.cwd, env, stdout: "pipe", stderr: "inherit" })
  const goos = (await new Response(proc.stdout).text()).trim()
  if ((await proc.exited) !== 0 || goos === "") throw new Error("go env GOOS failed")
  return goos
}

/** 同梱プラグインを置くフォルダと、その zip を埋め込む所（リポジトリから） */
export const BUNDLED_PLUGINS = "bundled-plugins"
export const BUNDLED_ZIPS = "internal/bundled/zips"

/** 同梱プラグインを 1 つずつ zip にまとめて BUNDLED_ZIPS に置く（本体を 1 度だけ作って pack-plugin を流す。中身が同じ zip は書かず、フォルダの無くなった zip は消す）。まとめられなければ投げる。
 * pack-plugin はこの機械の上で動くので、作る先の GOOS・GOARCH を渡さない */
export const packBundled = async (o: Pick<GoBuild, "cwd" | "stdio">): Promise<void> => {
  const root = o.cwd ?? "."
  const zips = join(root, BUNDLED_ZIPS)
  const folders = readdirSync(join(root, BUNDLED_PLUGINS), { withFileTypes: true })
    .filter(e => e.isDirectory())
    .map(e => e.name)
  const stdio = o.stdio ?? "inherit"
  const run = async (args: string[], what: string) => {
    const code = await Bun.spawn(args, { cwd: o.cwd, stdout: stdio, stderr: stdio, env: hostEnv() }).exited
    if (code !== 0) throw new Error(`${what} failed`)
  }
  const tmp = mkdtempSync(join(tmpdir(), "matomezu-pack-"))
  try {
    const packer = join(tmp, process.platform === "win32" ? "matomezu.exe" : "matomezu")
    await run(["go", "build", "-o", packer, "./cmd/matomezu"], "go build for pack-plugin")
    for (const name of folders) {
      const made = join(tmp, `${name}.zip`)
      await run([packer, "pack-plugin", join(BUNDLED_PLUGINS, name), "--out", made], `pack-plugin ${name}`)
      const at = join(zips, `${name}.zip`)
      const body = readFileSync(made)
      if (existsSync(at) && readFileSync(at).equals(body)) continue
      // 名前の終わりが .zip でない一時のファイルに書いてから置き換える（並んだビルドが、書きかけの zip を埋め込まない）
      const part = join(zips, `.${name}.zip.${process.pid}`)
      writeFileSync(part, body)
      renameSync(part, at)
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  for (const name of readdirSync(zips))
    if (name.endsWith(".zip") && !folders.includes(name.slice(0, -".zip".length))) rmSync(join(zips, name))
}

/** go build（作る先が Mac なら付け直しまで）の終わりのコード（0 で作れた）。前に同梱プラグインをまとめる（packBundled。まとめられなければ 1） */
export const goBuild = async (o: GoBuild): Promise<number> => {
  const stdio = o.stdio ?? "inherit"
  try {
    await packBundled(o)
  } catch (e) {
    console.error(e instanceof Error ? e.message : e)
    return 1
  }
  const built = await Bun.spawn(goBuildArgs(o), {
    cwd: o.cwd,
    stdout: stdio,
    stderr: stdio,
    env: { ...process.env, ...goBuildEnv(o) },
  }).exited
  if (built !== 0 || (await targetOS(o)) !== "darwin") return built
  return Bun.spawn(macSignArgs(o.out), { cwd: o.cwd, stdout: stdio, stderr: stdio, env: hostEnv() }).exited
}
