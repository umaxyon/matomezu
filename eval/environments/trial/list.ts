// 試しのワークフローに、流す環境と配布物の URL を渡す: bun eval/environments/trial/list.ts <環境の id>...
import { appendFileSync } from "node:fs"
import { ON_GITHUB } from "../updates/runs"
import { TARGETS } from "../updates/targets"

const list = await Promise.all(
  process.argv.slice(2).map(async id => {
    const t = ON_GITHUB.find(x => x.id === id)
    const r = await TARGETS.find(x => x.id === id)?.release()
    if (!t || !r?.url) throw new Error(`${id} の URL が無い`)
    return { id, os: t.os, version: r.version, url: r.url }
  }),
)
console.log(list)
appendFileSync(process.env.GITHUB_OUTPUT as string, `list=${JSON.stringify(list)}\n`)
