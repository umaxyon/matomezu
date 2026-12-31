// GitHub での通しに使う matomezu を、Windows と Mac の分だけ作る（ほかの機械とはつながない版）
//   bun eval/environments/updates/build.ts <置く所>
import { join, resolve } from "node:path"
import { goBuild } from "../../../scripts/go-build"
import { buildOnLoopback } from "../../follow/tool/far"

const out = resolve(process.argv[2] as string)
const repo = resolve(import.meta.dir, "../../..")
buildOnLoopback(repo, join(out, "../overlay"))
for (const [goos, goarch, name] of [
  ["windows", "amd64", "matomezu.exe"],
  ["darwin", "arm64", "matomezu"],
] as const) {
  const code = await goBuild({ out: join(out, name), tags: ["e2e"], goos, goarch, cwd: repo })
  if (code !== 0) process.exit(code)
}
