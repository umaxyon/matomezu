// 描き方の指針を比べる道具の、比べる画面のサーバー: 記録（results）を読んで、描いたページの絵と、AI に渡した指示を並べて見せる。
// 常駐は立てない（絵は回したときと shoot で results/images に撮ってある）
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { type Plan, type Row, readRows } from "../run"
import type { ReadPage } from "../tool/score"
import { sketch } from "../tool/sketch"
import type { Injection, Subject } from "../tool/strategy"
import page from "./index.html"

const ROOT = join(import.meta.dir, "..")
const RESULTS = join(ROOT, "results")

// 画面に渡す物（app.ts の Data と同じ形）
export interface Data {
  plans: (Plan & { id: string })[]
  subjects: Record<string, Pick<Subject, "title" | "request" | "set">>
  rows: (Row & { image: boolean })[]
  injections: Record<string, Injection[]>
}

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T
const jsonFiles = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith(".json")) : [])

function data(): Data {
  const plans = jsonFiles(join(ROOT, "plans")).map(f => ({
    ...readJson<Plan>(join(ROOT, "plans", f)),
    id: f.replace(/\.json$/, ""),
  }))
  const subjects: Data["subjects"] = {}
  for (const f of jsonFiles(join(ROOT, "subjects"))) {
    const s = readJson<Subject>(join(ROOT, "subjects", f))
    subjects[s.id] = { title: s.title, request: s.request, set: s.set }
  }
  // 同じ組は最後の記録で。回し直しの印の付いた回は出さない
  const latest = [...new Map(readRows().filter(x => !x.stale).map(x => [x.key, x])).values()]
  const rows = latest.map(x => ({
    ...x,
    image: !!x.pageFile && existsSync(join(RESULTS, "images", x.pageFile.replace(/\.json$/, ".png"))),
  }))
  const injections: Data["injections"] = {}
  for (const f of jsonFiles(join(RESULTS, "injections")))
    injections[f.replace(/\.json$/, "")] = readJson<Injection[]>(join(RESULTS, "injections", f))
  return { plans, subjects, rows, injections }
}

// 名前に使える物だけ（results の外を読ませない）
const safe = (name: string) => /^[0-9a-f]+\.(json|png)$/.test(name)

export async function compare() {
  const server = Bun.serve({
    port: Number(process.env.EVAL_COMPARE_PORT ?? 0),
    hostname: "127.0.0.1",
    routes: {
      "/": page,
      "/api/data": () => Response.json(data()),
      "/api/prompt/:hash": req => {
        const file = join(RESULTS, "prompts", `${req.params.hash}.json`)
        return safe(`${req.params.hash}.json`) && existsSync(file)
          ? Response.json(readJson(file))
          : new Response("not found", { status: 404 })
      },
      "/images/:name": req => {
        const file = join(RESULTS, "images", req.params.name)
        return safe(req.params.name) && existsSync(file)
          ? new Response(Bun.file(file))
          : new Response("not found", { status: 404 })
      },
      "/sketch/:name": req => {
        const file = join(RESULTS, "pages", req.params.name)
        if (!safe(req.params.name) || !existsSync(file)) return new Response("not found", { status: 404 })
        const read = readJson<ReadPage>(file)
        return new Response(sketch(read.page as never, true), { headers: { "Content-Type": "image/svg+xml" } })
      },
    },
    development: false,
  })
  console.log(`比べる画面: ${server.url}`)
  console.log("見終わったら Ctrl+C で止める")
  await new Promise(() => undefined)
}
