// 本体の実行ファイル（./cmd/matomezu）を作る go build。リリース（npm-pack.ts）・開発の常駐（dev.ts）・取り込みのキュー（merge-queue.ts）・e2e（e2e-build.ts）が使う。
// cgo を使わない（CGO_ENABLED=0）。作る先の OS と CPU は goos・goarch（無ければ環境の GOOS・GOARCH か、go の既定）。
// 作る先が Mac なら、署名の識別子を matomezu に付け直す（cmd/macsign。conventions/architecture.md の LAN の決まり）。付け直せなければビルドの失敗にする
export const MAC_IDENTIFIER = "matomezu"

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

export const goBuildArgs = (o: GoBuild) => [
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

export const goBuildEnv = (o: GoBuild): Record<string, string> => ({
  CGO_ENABLED: "0",
  ...(o.goos ? { GOOS: o.goos } : {}),
  ...(o.goarch ? { GOARCH: o.goarch } : {}),
})

/** 付け直しの道具を流すコマンド。道具はこの機械の上で動くので、作る先の GOOS・GOARCH を渡さない */
export const macSignArgs = (out: string) => ["go", "run", "./cmd/macsign", "-id", MAC_IDENTIFIER, out]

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

/** go build（作る先が Mac なら付け直しまで）の終わりのコード（0 で作れた） */
export const goBuild = async (o: GoBuild): Promise<number> => {
  const stdio = o.stdio ?? "inherit"
  const built = await Bun.spawn(goBuildArgs(o), {
    cwd: o.cwd,
    stdout: stdio,
    stderr: stdio,
    env: { ...process.env, ...goBuildEnv(o) },
  }).exited
  if (built !== 0 || (await targetOS(o)) !== "darwin") return built
  return Bun.spawn(macSignArgs(o.out), { cwd: o.cwd, stdout: stdio, stderr: stdio, env: hostEnv() }).exited
}
