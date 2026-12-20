// 描き方の指針を比べる道具: 回す表（eval/drawing/plans/*.json）の組ごとに、試しの常駐（別の保管庫フォルダの開発版）を立て、
// AI のプログラムを画面なしで起動してお題を図面に描かせ、描いた図を数えて 1 回 1 行の記録（results/runs.jsonl）に足し、比べる表（results/report.md）を書く。
//
//   bun eval/drawing/run.ts run <plan>      回す（記録に済んだ組は飛ばす。--fresh で記録を見ずに回す。--rebuild で実行ファイルを作り直す）
//   bun eval/drawing/run.ts rescore         記録の回を、試しの常駐に残った図から数え直す（数え方を直したとき）
//   bun eval/drawing/run.ts sketch <回の鍵の頭か pageFile の頭>  描いた図の見取り図（数え方が見る外枠・文字・線）を results/pages/<pageFile>.svg に
//   bun eval/drawing/run.ts view [--rebuild]   試しの常駐を画面つきで立て、描いた物をブラウザで見る（Ctrl+C で止める）
//   bun eval/drawing/run.ts report          記録から比べる表を書く
//
// 手順とプログラム・モデル・ストラテジの足し方は、このフォルダの README

import { createHash, randomUUID } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { mcpWrapper, PROGRAMS, probe, type Resident } from "./tool/programs"
import {
  aiGet,
  ensureBinary,
  ensureScreen,
  screenURL,
  startResident,
  userData,
  userPerform,
  writeGuides,
} from "./tool/resident"
import { type Plan, type Row, readRows, reportText } from "./tool/records"
import { type ReadPage, score } from "./tool/score"
import { sketch } from "./tool/sketch"
import {
  applyInjections,
  type Cell,
  DRAWING,
  type Injection,
  productOnly,
  type Strategy,
  type Subject,
} from "./tool/strategy"

const ROOT = import.meta.dir
const CACHE = join(ROOT, ".cache")
const RUNS = join(ROOT, "results", "runs.jsonl")
const REPORT = join(ROOT, "results", "report.md")
const PAGES = join(ROOT, "results", "pages")
const IMAGES = join(ROOT, "results", "images")
const INJECTIONS = join(ROOT, "results", "injections")
const PROMPTS = join(ROOT, "results", "prompts")
const CELL_TIMEOUT_MS = Number(process.env.EVAL_CELL_TIMEOUT_SEC ?? 900) * 1000



const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const hashOf = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 12)
// 差し込みのハッシュ: AI に渡す所だけで作る（日本語の版 ja は見る人のための物で、変えても別の組にしない）
const injectionsHash = (injections: readonly Injection[]) => hashOf(injections.map(({ ja: _, ...given }) => given))

// 差し込んだ文を results/injections/<ハッシュ>.json に残す（比べる画面が読む）
function keepInjections(injections: readonly Injection[]): string {
  const hash = injectionsHash(injections)
  mkdirSync(INJECTIONS, { recursive: true })
  writeFileSync(join(INJECTIONS, `${hash}.json`), JSON.stringify(injections, null, 2))
  return hash
}

// ページの絵を試しの常駐に描かせて results/images/<pageFile の名前>.png に残す（比べる画面が読む。描けなければ理由を返す）
async function shootPage(r: Resident, page: string, pageFile: string): Promise<string | undefined> {
  const got = await aiGet<{ ok: boolean; reason?: string; data?: string; svg?: string }>(r, `/api/ai/pages/${page}/image`)
  if (!got.ok || !got.data) return got.reason ?? "絵が無い"
  mkdirSync(IMAGES, { recursive: true })
  writeFileSync(join(IMAGES, pageFile.replace(/\.json$/, ".png")), Buffer.from(got.data, "base64"))
  return undefined
}
// 済んだ組の鍵（差し込みの中身が変われば別の組）
const keyOf = (c: Omit<Cell, "subject"> & { subject: string }, injections: string) =>
  [c.program, c.model, c.effort ?? "", c.mode, c.strategy, injections, c.subject, c.repeat].join("|")

function loadSubject(id: string): Subject {
  return JSON.parse(readFileSync(join(ROOT, "subjects", `${id}.json`), "utf8")) as Subject
}

async function loadStrategy(id: string): Promise<Strategy> {
  return (await import(join(ROOT, "strategies", `${id}.ts`))).default as Strategy
}

function cliVersion(program: string): string {
  const p = Bun.spawnSync([program === "claude" ? "claude" : "codex", "--version"], {
    stdout: "pipe",
    stderr: "ignore",
  })
  return p.stdout.toString().trim()
}


// 頼みの文
// 頼みの文。ページを用意した回（page）はそこに描かせ、用意しない回（book だけ）はそのブックに合うタイプのページを 1 枚足すところから任せる
function promptOf(cell: Cell, room: string, at: { page: string } | { book: string }, before: string, after: string): string {
  return [
    before,
    `Join matomezu with the join tool as the workroom "${room}". If it answers that you wait for the user, call view every few seconds until you have joined (the user accepts it soon).`,
    "page" in at
      ? `Then draw what the request below asks on the drawing page ${at.page} (it is empty and already made: draw on it, do not make another page or book). Write the texts of the figure in Japanese.`
      : `Then write what the request below asks as one page in the book ${at.book} (it is empty: add the page to it with the page type that shows it best, and do not make another book). Write its texts in Japanese.`,
    `Request: ${cell.subject.request}`,
    "When the figure is finished, answer with one line that it is done.",
    after,
  ]
    .filter(s => s.trim())
    .join("\n\n")
}

// 頼まれた参加を、そのワークルームの名前の新しいワークルームに受け入れる（試しの常駐だけで。利用者が 2026-12-12 に認めた）
async function acceptJoin(r: Resident, room: string, until: () => boolean): Promise<boolean> {
  while (!until()) {
    const data = await userData(r)
    const participants = (
      data.records as Record<string, Record<string, { id: string; state: string; wantedName?: string }>>
    )["@matomezu/base:participant"]
    const asked = Object.values(participants ?? {}).find(x => x.state === "requested" && x.wantedName === room)
    if (asked) {
      await userPerform(
        r,
        "@matomezu/base:participant-accept",
        { newWorkroom: { name: room, bird: "@matomezu/base:bird-kind-inko", palette: "@matomezu/base:bird-palette-orange" } },
        { record: asked.id },
      )
      return true
    }
    await sleep(500)
  }
  return false
}

// 差し替えの指針が actions に載ったか（載っていなければ、指針ありの回が黙って指針なしになる）
async function guidesLive(r: Resident, guides: Record<string, { guide?: string }>): Promise<boolean> {
  const got = await aiGet<{ pageTypes?: { id: string; drawingGuide?: string }[] }>(
    r,
    `/api/ai/catalog?ids=${encodeURIComponent(DRAWING)}`,
  )
  const drawing = got.pageTypes?.find(t => t.id === DRAWING)
  return (drawing?.drawingGuide ?? "") === (guides[DRAWING]?.guide ?? "")
}

async function runCell(
  r: Resident,
  cell: Cell,
  plan: string,
  injections: readonly Injection[],
  marker: string,
): Promise<Row> {
  const program = PROGRAMS[cell.program]
  if (!program) throw new Error(`知らないプログラム ${cell.program}（programs.ts の PROGRAMS）`)
  const applied = applyInjections(injections)
  // 差し込まない所は空の文字で書く（製品の図面のタイプが持つ指針も消し、差し込んだ物だけを比べる）
  const drawing = applied.guides[DRAWING]
  applied.guides[DRAWING] = { guide: drawing?.guide ?? "", index: drawing?.index ?? "" }
  writeGuides(r, applied.guides)
  if (!(await guidesLive(r, applied.guides)))
    throw new Error("差し替えの指針が actions に載らなかった（試しの常駐の実行ファイルが古いなら --rebuild）")
  const injected = keepInjections(injections)
  const key = keyOf({ ...cell, subject: cell.subject.id }, injected)
  const room = `eval-${createHash("sha256").update(`${key}|${Date.now()}`).digest("hex").slice(0, 10)}`
  const choose = cell.subject.types !== undefined
  // ブックの名前は、画面で見たときに回が分かるように（同じフォルダで重ならないように部屋の名前を添える）
  const title = `${cell.program} ${cell.model}${cell.effort ? ` ${cell.effort}` : ""} / ${cell.strategy} / ${cell.subject.id} #${cell.repeat} (${room})`
  const made = await userPerform<{ book: string; page?: { page: string } }>(r, "@matomezu/base:book-create", {
    title,
    ...(choose
      ? {}
      : { page: { type: DRAWING, title: cell.subject.title, paper: "@matomezu/base:a4", orientation: "landscape" } }),
  })
  const base: Row = {
    at: new Date().toISOString(),
    plan,
    key,
    program: cell.program,
    model: cell.model,
    ...(cell.effort ? { effort: cell.effort } : {}),
    mode: cell.mode,
    strategy: cell.strategy,
    subject: cell.subject.id,
    set: cell.subject.set,
    repeat: cell.repeat,
    injections: injected,
    productOnly: productOnly(injections),
    cli: cliVersion(cell.program),
    status: "failed",
    seconds: 0,
    readType: false,
    book: made.book,
    ...(made.page ? { page: made.page.page } : {}),
  }
  const work = mkdtempSync(join(tmpdir(), "matomezu-eval-"))
  const cellDir = join(work, "cell")
  mkdirSync(cellDir)
  const session = randomUUID()
  const mcp = mcpWrapper(r, work, program, cellDir, session)
  if (!(await probe(mcp, marker))) return { ...base, error: "MCP が試しの常駐に届かない（回さなかった）" }
  const prompt = promptOf(cell, room, made.page ? { page: made.page.page } : { book: made.book }, applied.before, applied.after)
  const promptHash = hashOf(prompt)
  mkdirSync(PROMPTS, { recursive: true })
  writeFileSync(join(PROMPTS, `${promptHash}.json`), JSON.stringify({ text: prompt }))
  const launch = program.launch({
    prompt,
    model: cell.model,
    effort: cell.effort,
    mcp,
    cell: cellDir,
    session,
  })
  const started = Date.now()
  const child = Bun.spawn(launch.cmd, {
    cwd: cellDir,
    env: { ...process.env, ...launch.env, CLAUDE_PROJECT_DIR: cellDir },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  })
  let exited = false
  const accepted = acceptJoin(r, room, () => exited).catch((e: Error) => {
    console.log(`  受け入れに失敗: ${e.message}`)
    child.kill()
    return false
  })
  const timer = setTimeout(() => child.kill(), CELL_TIMEOUT_MS)
  const stdout = await new Response(child.stdout).text()
  const code = await child.exited
  exited = true
  clearTimeout(timer)
  writeFileSync(join(work, "stdout.txt"), stdout)
  const usage = program.read(stdout)
  const row: Row = {
    ...base,
    seconds: Math.round((Date.now() - started) / 1000),
    usage,
    prompt: promptHash,
    readType: false,
    status: Date.now() - started >= CELL_TIMEOUT_MS ? "timeout" : code === 0 ? "done" : "failed",
  }
  if (!(await accepted)) return { ...row, status: "not-joined", error: `参加の頼みが来なかった（${work}/stdout.txt）` }
  try {
    // タイプを選ばせた回は、AI が足した最初のページを数える
    let page = made.page?.page
    if (!page) {
      const outline = await aiGet<{ book: { lineup?: { kind: string; id: string }[] } }>(
        r,
        `/api/ai/books/${made.book}?outline=1`,
      )
      page = outline.book.lineup?.find(x => x.kind === "page")?.id
      if (!page) return { ...row, error: "ページを足さなかった" }
    }
    const read = await aiGet<ReadPage>(r, `/api/ai/pages/${page}`)
    mkdirSync(PAGES, { recursive: true })
    const pageFile = `${hashOf(`${key}|${row.at}`)}.json`
    writeFileSync(join(PAGES, pageFile), JSON.stringify(read))
    const pageType = read.page.type ?? ""
    const shot = await shootPage(r, page, pageFile).catch((e: Error) => e.message)
    if (shot) console.log(`  絵を撮れなかった: ${shot}`)
    return {
      ...row,
      page,
      pageType,
      readType: usage.actionsIds.includes(pageType),
      pageFile,
      score: score(read, cell.subject),
    }
  } catch (e) {
    return { ...row, error: `数えられなかった: ${(e as Error).message}` }
  }
}

async function run(planName: string, fresh: boolean, rebuild: boolean) {
  const plan = JSON.parse(readFileSync(join(ROOT, "plans", `${planName}.json`), "utf8")) as Plan
  const done = new Set(
    fresh
      ? []
      : readRows()
          .filter(x => x.status === "done" && !x.stale)
          .map(x => x.key),
  )
  const strategies = new Map<string, Strategy>()
  for (const id of plan.strategies) strategies.set(id, await loadStrategy(id))
  const cells: { cell: Cell; injections: Injection[] }[] = []
  for (const p of plan.programs)
    for (const mode of plan.modes)
      for (const strategy of plan.strategies)
        for (const subject of plan.subjects)
          for (let repeat = 1; repeat <= plan.repeats; repeat++) {
            const cell: Cell = { ...p, mode, strategy, subject: loadSubject(subject), repeat }
            cells.push({ cell, injections: (strategies.get(strategy) as Strategy).inject(cell) })
          }
  const todo = cells.filter(
    c => !done.has(keyOf({ ...c.cell, subject: c.cell.subject.id }, injectionsHash(c.injections))),
  )
  console.log(`${plan.title}: ${cells.length} 組のうち ${todo.length} 組を回す`)
  if (todo.length === 0) return
  const binary = await ensureBinary(CACHE, rebuild)
  // 画面つきで立てる（AI の read_image と、比べる画面の絵を撮るのに、常駐が見えない窓でページを描く）
  const r = await startResident(ROOT, binary, await ensureScreen(CACHE, rebuild))
  const stop = async () => {
    await r.stop()
    process.exit(130)
  }
  process.on("SIGINT", stop)
  process.on("SIGTERM", stop)
  try {
    const marker = `eval-marker-${Date.now()}`
    await userPerform(r, "@matomezu/base:book-create", { title: marker })
    mkdirSync(join(ROOT, "results"), { recursive: true })
    for (const [i, { cell, injections }] of todo.entries()) {
      const label = `${cell.program}/${cell.model}${cell.effort ? `/${cell.effort}` : ""} ${cell.strategy} ${cell.subject.id} #${cell.repeat}`
      console.log(`[${i + 1}/${todo.length}] ${label}`)
      const row = await runCell(r, cell, planName, injections, marker)
      appendFileSync(RUNS, `${JSON.stringify(row)}\n`)
      const s = row.score
      console.log(
        `  ${row.status} ${row.seconds}s${s ? ` 重なり ${s.overlaps} 切れ ${s.truncated} 交わり ${s.crossings} 横切り ${s.crossesBox} 言葉 ${s.words.toFixed(2)} 線 ${s.linesOk.toFixed(2)} 内包 ${s.nestOk.toFixed(2)}` : ""}${row.error ? ` ${row.error}` : ""}`,
      )
      if (row.error?.startsWith("MCP が試しの常駐に届かない")) throw new Error(row.error)
    }
  } finally {
    await r.stop()
  }
  report()
}

// 前の回の分を書き足す: 差し込んだ文（今のストラテジで作り直し、ハッシュが記録と合う物だけ）と、ページの絵（.home に残るブックから撮る）
async function shoot(rebuild: boolean) {
  const rows = readRows()
  const strategies = new Map<string, Strategy | undefined>()
  let kept = 0
  for (const row of rows) {
    if (existsSync(join(INJECTIONS, `${row.injections}.json`))) continue
    if (!strategies.has(row.strategy)) strategies.set(row.strategy, await loadStrategy(row.strategy).catch(() => undefined))
    const strategy = strategies.get(row.strategy)
    if (!strategy || !existsSync(join(ROOT, "subjects", `${row.subject}.json`))) continue
    const injections = strategy.inject({ ...row, subject: loadSubject(row.subject) })
    if (injectionsHash(injections) !== row.injections) continue
    keepInjections(injections)
    kept++
  }
  console.log(`差し込んだ文を ${kept} 組残した（ストラテジが変わって合わない組は残さない）`)
  const todo = rows.filter(x => x.page && x.pageFile && !existsSync(join(IMAGES, x.pageFile.replace(/\.json$/, ".png"))))
  if (todo.length === 0) return
  const r = await startResident(ROOT, await ensureBinary(CACHE, rebuild), await ensureScreen(CACHE, rebuild))
  try {
    for (const [i, row] of todo.entries()) {
      const why = await shootPage(r, row.page as string, row.pageFile as string).catch((e: Error) => e.message)
      console.log(`[${i + 1}/${todo.length}] ${row.key}${why ? ` 撮れなかった: ${why}` : ""}`)
    }
  } finally {
    await r.stop()
  }
}

// 条件が違った回に、回し直しの印を付ける: read_image を呼んだ回（画面なしの常駐では絵が返らなかった）
function staleReadImage() {
  const rows = readRows()
  let marked = 0
  const out = rows.map(x => {
    // 頼みの文（prompt）を残した回は画面つきの常駐で回した物
    if (x.stale || x.status !== "done" || !x.usage?.toolCalls?.read_image || x.prompt) return x
    marked++
    return { ...x, stale: true as const }
  })
  writeFileSync(RUNS, out.map(x => `${JSON.stringify(x)}\n`).join(""))
  console.log(`${marked} 回に回し直しの印を付けた（run で同じ plan を回すと、その組だけ回し直す）`)
}

// 記録の回を数え直す。残した read_page の答え（results/pages）を読み、無い古い回だけ試しの常駐から読む
async function rescore() {
  const rows = readRows()
  const old = rows.some(x => x.page && x.score && !x.pageFile)
  const r = old ? await startResident(ROOT, await ensureBinary(CACHE, false)) : undefined
  try {
    const next: Row[] = []
    for (const row of rows) {
      if (!row.page || !row.score) {
        next.push(row)
        continue
      }
      let pageFile = row.pageFile
      if (!pageFile && r) {
        // 古い回は試しの常駐から読み、残す
        pageFile = `${hashOf(`${row.key}|${row.at}`)}.json`
        mkdirSync(PAGES, { recursive: true })
        writeFileSync(join(PAGES, pageFile), JSON.stringify(await aiGet<ReadPage>(r, `/api/ai/pages/${row.page}`)))
      }
      const read = JSON.parse(readFileSync(join(PAGES, pageFile as string), "utf8")) as ReadPage
      // 鍵も今の形で書き直す（差し込みの中身のハッシュを入れる前の回のため）
      const key = keyOf(row, row.injections)
      next.push({ ...row, key, pageFile, score: score(read, loadSubject(row.subject)) })
    }
    writeFileSync(RUNS, next.map(x => `${JSON.stringify(x)}\n`).join(""))
    console.log(`${next.filter(x => x.score).length} 回を数え直した`)
  } finally {
    await r?.stop()
  }
  report()
}

// 試しの常駐を画面つきで立て、ブラウザで開く URL を出す。記録の回のブックの名前を、回が分かる名前にそろえる
async function view(rebuild: boolean) {
  const screen = await ensureScreen(CACHE, rebuild)
  const r = await startResident(ROOT, await ensureBinary(CACHE, rebuild), screen)
  const stop = async () => {
    await r.stop()
    process.exit(0)
  }
  process.on("SIGINT", stop)
  process.on("SIGTERM", stop)
  // 言語は開いた窓の言語にする（値を消すと、窓が自分の言語を書く）
  await userPerform(r, "@matomezu/base:settings-set", { values: { "@matomezu/base:lang": null } })
  for (const row of readRows()) {
    if (!row.book) continue
    const title = `${row.program} ${row.model}${row.effort ? ` ${row.effort}` : ""} / ${row.strategy} / ${row.subject} #${row.repeat} (${row.book.slice(0, 8)})`
    await userPerform(r, "@matomezu/base:book-update", { title }, { book: row.book }).catch(() => undefined)
  }
  console.log(`ブラウザで開く（書庫の日付のフォルダに、回ごとのブックが並ぶ）: ${await screenURL(r)}`)
  console.log("見終わったら Ctrl+C で試しの常駐を止める")
  await new Promise(() => undefined)
}

// 記録から比べる表を書く: プログラム・モデル・effort・ストラテジ・お題の組（tune / check）ごとに、平均と最悪
export function report() {
  mkdirSync(join(ROOT, "results"), { recursive: true })
  writeFileSync(REPORT, reportText(readRows()))
  console.log(`比べる表: ${REPORT}`)
}


if (import.meta.main) {
  const [cmd, plan] = process.argv.slice(2)
  const flags = new Set(process.argv.slice(2).filter(a => a.startsWith("--")))
  if (cmd === "run" && plan) await run(plan, flags.has("--fresh"), flags.has("--rebuild"))
  else if (cmd === "rescore") await rescore()
  else if (cmd === "shoot") await shoot(flags.has("--rebuild"))
  else if (cmd === "stale" && plan === "read-image") staleReadImage()
  else if (cmd === "compare") await (await import("./viewer/server")).compare()
  else if (cmd === "sketch") {
    const want = process.argv[3] ?? ""
    const rows = readRows().filter(x => x.pageFile && (x.pageFile.startsWith(want) || x.key.startsWith(want)))
    for (const row of rows) {
      const file = join(PAGES, (row.pageFile as string).replace(/\.json$/, ".svg"))
      writeFileSync(file, sketch((JSON.parse(readFileSync(join(PAGES, row.pageFile as string), "utf8")) as ReadPage).page))
      console.log(`${row.key}: ${file}`)
    }
  } else if (cmd === "view") await view(process.argv.includes("--rebuild"))
  else if (cmd === "report") report()
  else {
    console.log("使い方: bun eval/drawing/run.ts run <plan>（eval/drawing/plans の名前）| rescore | sketch <鍵> | view | report")
    console.log(`回す表: ${readdirSync(join(ROOT, "plans")).join(", ")}`)
    process.exit(2)
  }
}
