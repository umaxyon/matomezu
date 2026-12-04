// 本体の実行ファイル（./cmd/matomezu）を作る go build。リリース（npm-pack.ts）・開発の常駐（dev.ts）・取り込みのキュー（merge-queue.ts）・e2e（e2e-build.ts）が使う。
// cgo を使わない（CGO_ENABLED=0）。作る先の OS と CPU は goos・goarch（無ければ環境の GOOS・GOARCH か、go の既定）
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

/** go build の終わりのコード（0 で作れた） */
export const goBuild = (o: GoBuild): Promise<number> => {
  const stdio = o.stdio ?? "inherit"
  return Bun.spawn(goBuildArgs(o), {
    cwd: o.cwd,
    stdout: stdio,
    stderr: stdio,
    env: { ...process.env, ...goBuildEnv(o) },
  }).exited
}
