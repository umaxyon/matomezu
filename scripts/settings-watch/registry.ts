// 試しの版だけを出す偽の npm レジストリ（scripts/settings-watch.ts が、場合ごとに閉じたネットワークの中で立てる）
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { REGISTRY, REGISTRY_PORT } from "./cases"

/** 出ている版 1 つ。tgz は packages のフォルダの中のファイル名 */
export type Published = { name: string; version: string; manifest: object; tgz: string; ageMinutes: number }

const versionsOf = (all: Published[], name: string) => all.filter(p => p.name === name)

/** released は、今出ている版（あとから足せる） */
export function serveRegistry(packages: string, released: Published[]) {
  const started = Date.now()
  const time = (p: Published) => new Date(started - p.ageMinutes * 60_000).toISOString()
  return Bun.serve({
    hostname: "127.0.0.1",
    port: REGISTRY_PORT,
    fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname).slice(1)
      const file = released.find(p => path === `-/${p.tgz}`)
      if (file) return new Response(readFileSync(join(packages, file.tgz)))
      const found = versionsOf(released, path)
      const latest = found.at(-1)
      if (!latest) return Response.json({}, { status: 404 })
      const versions = Object.fromEntries(
        found.map(p => {
          const integrity = `sha512-${createHash("sha512")
            .update(readFileSync(join(packages, p.tgz)))
            .digest("base64")}`
          return [p.version, { ...p.manifest, dist: { tarball: `${REGISTRY}-/${p.tgz}`, integrity } }]
        }),
      )
      const body = { name: path, "dist-tags": { latest: latest.version }, versions, modified: time(latest) }
      // bun は、出ている版の一覧を何分か覚える。覚えさせると、続けて流す更新が新しい版に気付かない
      const headers = { "cache-control": "max-age=0" }
      // 公開の npm と同じに、短い形には出た時刻を入れない
      if (req.headers.get("accept")?.startsWith("application/vnd.npm.install-v1+json"))
        return Response.json(body, { headers: { ...headers, "content-type": "application/vnd.npm.install-v1+json" } })
      return Response.json({ ...body, time: Object.fromEntries(found.map(p => [p.version, time(p)])) }, { headers })
    },
  })
}
