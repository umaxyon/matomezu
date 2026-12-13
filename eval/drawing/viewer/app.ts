// 比べる画面: 行が AI の組（プログラム・モデル・effort・モード）、列がストラテジの表に、お題ごとの描いたページの絵を並べる。
// 回を押すと右に指示と結果を出し、2 つに印を付けると大きな絵で並べて比べる
import type { Data } from "./server"

type Run = Data["rows"][number]

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
// 要素を作る（props は要素に写す。型は緩めに: タグごとの型の和は tsc が組めない）
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...kids: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...kids)
  return e
}

const data = (await (await fetch("/api/data")).json()) as Data
const checked = new Set<string>()
let selected: Run | undefined

const short = (type: string | undefined) => (type ?? "").replace(/@matomezu\/[^:]+:/g, "")
const imageOf = (r: Run) => (r.pageFile ? r.pageFile.replace(/\.json$/, ".png") : "")
const groupName = (p: { program: string; model: string; effort?: string }, mode?: string) =>
  [p.program, p.model, p.effort, mode && mode !== "default" ? mode : undefined].filter(Boolean).join(" ")
const idOf = (r: Run) => r.key

// 回のある比べだけを選べるようにする
const plans = data.plans.filter(p => data.rows.some(r => r.plan === p.id))
for (const p of plans) $("plan").append(el("option", { value: p.id, textContent: `${p.id}: ${p.title}` }))
$<HTMLSelectElement>("plan").value = plans.at(-1)?.id ?? ""

function planNow() {
  return plans.find(p => p.id === $<HTMLSelectElement>("plan").value)
}

function fillSubjects() {
  const plan = planNow()
  const sel = $<HTMLSelectElement>("subject")
  sel.replaceChildren(
    ...(plan?.subjects ?? []).map(id => el("option", { value: id, textContent: `${data.subjects[id]?.title ?? id}（${id}）` })),
  )
}

// 表のセルに入る回: 組・ストラテジ・お題が同じ回（比べをまたいでも同じ組は同じセル）。古い順
function runsOf(p: Data["plans"][number]["programs"][number], mode: string, strategy: string, subject: string) {
  return data.rows
    .filter(
      r =>
        r.program === p.program &&
        r.model === p.model &&
        (r.effort ?? "") === (p.effort ?? "") &&
        r.mode === mode &&
        r.strategy === strategy &&
        r.subject === subject,
    )
    .sort((a, b) => a.repeat - b.repeat)
}

function picture(r: Run): HTMLElement {
  if (!r.image) return el("div", { className: "nopic", textContent: r.status === "done" ? "絵が無い（shoot で撮る）" : r.status })
  const box = el("div", { className: "pic" }, el("img", { src: `/images/${imageOf(r)}`, loading: "lazy" }))
  if ($<HTMLInputElement>("overlay").checked && r.pageFile)
    box.append(el("img", { className: "sketch", src: `/sketch/${r.pageFile}` }))
  return box
}

function verdict(r: Run): HTMLElement {
  const s = r.score
  const tag = el("div", { className: "tag" })
  if (s?.chosen) tag.append(short(s.chosen))
  if (s?.typeOk !== undefined) tag.append(el("span", { className: s.typeOk ? "ok" : "ng", textContent: s.typeOk ? "○" : "×" }))
  if (s) tag.append(`言葉 ${s.words.toFixed(2)} 交わり ${s.crossings} 重なり ${s.overlaps}`)
  else tag.append(r.status)
  return tag
}

function drawGrid() {
  const plan = planNow()
  const subject = $<HTMLSelectElement>("subject").value
  const grid = $("grid")
  $("request").textContent = data.subjects[subject]?.request ?? ""
  if (!plan) return grid.replaceChildren()
  grid.style.gridTemplateColumns = `120px repeat(${plan.strategies.length}, minmax(0, 360px))`
  const cells: HTMLElement[] = [el("div"), ...plan.strategies.map(s => el("div", { className: "head", textContent: s }))]
  for (const p of plan.programs)
    for (const mode of plan.modes) {
      cells.push(el("div", { className: "rowhead", textContent: groupName(p, mode) }))
      for (const strategy of plan.strategies) {
        const runs = runsOf(p, mode, strategy, subject)
        if (runs.length === 0) {
          cells.push(el("div", { className: "cell empty", textContent: "回していない" }))
          continue
        }
        const cell = el("div", { className: "cell" })
        for (const r of runs) {
          const id = idOf(r)
          const pick = el("input", { type: "checkbox", checked: checked.has(id), title: "並べて比べる" })
          pick.addEventListener("click", e => {
            e.stopPropagation()
            if (pick.checked) checked.add(id)
            else checked.delete(id)
            $<HTMLButtonElement>("compare").disabled = checked.size !== 2
          })
          const shot = el("div", { className: `shot${selected && idOf(selected) === id ? " on" : ""}` }, picture(r))
          const tag = verdict(r)
          tag.prepend(pick, runs.length > 1 ? `#${r.repeat}` : "")
          shot.append(tag)
          shot.addEventListener("click", () => {
            selected = r
            drawGrid()
            void drawDetail($("detail"), r)
          })
          cell.append(shot)
        }
        cells.push(cell)
      }
    }
  grid.replaceChildren(...cells)
}

const section = (title: string, ...body: (Node | string)[]) => el("section", {}, el("h3", { textContent: title }), ...body)

// 回の指示と結果: 頼みの文・差し込んだ指針の文・AI の動き・数えた結果・実物の開き方
// 箱ごとに最後に頼んだ回の番号（頼みの文の読み込みが遅れて返ったとき、前の回で上書きしない）
const asked = new WeakMap<HTMLElement, number>()
let askCount = 0

async function drawDetail(box: HTMLElement, r: Run) {
  const ask = ++askCount
  asked.set(box, ask)
  const english = $<HTMLInputElement>("english").checked
  let prompt = `${data.subjects[r.subject]?.request ?? ""}\n\n（この回は AI に渡した全文を残していない。上はお題の頼みだけ）`
  if (r.prompt) {
    const res = await fetch(`/api/prompt/${r.prompt}`)
    if (res.ok) prompt = ((await res.json()) as { text: string }).text
  }
  const injections = data.injections[r.injections]
  const guides =
    r.strategy === "none"
      ? [el("p", { textContent: "なし" })]
      : injections === undefined
        ? [el("p", { className: "hint", textContent: "残っていない（ストラテジがあとで変わった回）" })]
        : injections.map(i =>
            el(
              "div",
              {},
              el("p", { className: "hint", textContent: `${i.point}${i.pageType ? ` ${short(i.pageType)}` : ""}` }),
              el("pre", { textContent: english || !i.ja ? i.text : i.ja }),
            ),
          )
  const u = r.usage
  const s = r.score
  if (asked.get(box) !== ask) return
  box.replaceChildren(
    el("strong", { textContent: `${groupName(r, r.mode)} / ${r.strategy} / ${r.subject} #${r.repeat}` }),
    section("頼みの文", el("pre", { textContent: prompt })),
    section(`差し込んだ指針の文${english ? "（英語）" : "（日本語。無い物は英語）"}`, ...guides),
    section(
      "AI の動き",
      el("pre", {
        textContent: u
          ? [
              `${r.status} ${r.seconds} 秒${u.costUSD !== undefined ? ` ${u.costUSD.toFixed(2)} USD` : ""}`,
              `呼んだ: ${Object.entries(u.toolCalls)
                .map(([k, n]) => `${k} ${n}`)
                .join("、")}`,
              `全文を読んだ: ${u.actionsIds.map(short).join("、") || "なし"}`,
              `最後の答え: ${u.final ?? ""}`,
            ].join("\n")
          : r.status,
      }),
    ),
    section(
      "数えた結果",
      el("pre", {
        textContent: s
          ? [
              s.chosen ? `選んだタイプ: ${short(s.chosen)} ${s.typeOk ? "○" : "×"}` : "",
              `言葉 ${s.words.toFixed(2)} 線 ${s.linesOk.toFixed(2)} 内包 ${s.nestOk.toFixed(2)} 紙 ${s.paperUse}`,
              `重なり ${s.overlaps} 切れ ${s.truncated} 交わり ${s.crossings} 横切り ${s.crossesBox} 縁 ${s.edgeRuns} 端の字 ${s.endText} 戻り ${s.reenters}`,
              s.missing.length ? `足りない: ${s.missing.join("、")}` : "足りない物なし",
            ]
              .filter(Boolean)
              .join("\n")
          : (r.error ?? r.status),
      }),
    ),
    section(
      "実物を開く",
      el("pre", {
        textContent: r.book
          ? `bun eval/drawing/run.ts view で試しの常駐を開き、書庫のドキュメントの日付のフォルダから「${[r.program, r.model, r.effort].filter(Boolean).join(" ")} / ${r.strategy} / ${r.subject} #${r.repeat}」で始まる名前のブックを開く（同じ名前が並ぶときは新しい方）`
          : "ブックが無い",
      }),
    ),
  )
}

// 印を付けた 2 つを大きな絵で並べる
async function drawSide() {
  const runs = data.rows.filter(r => checked.has(idOf(r)))
  const cols = await Promise.all(
    runs.map(async r => {
      const detail = el("div")
      await drawDetail(detail, r)
      const head = el("div", { className: "head" }, `${groupName(r, r.mode)} / ${r.strategy} `)
      head.append(verdict(r))
      return el("div", { className: "col" }, head, picture(r), detail)
    }),
  )
  $("side").replaceChildren(...cols)
}

function show(side: boolean) {
  $("list").hidden = side
  $("side").hidden = !side
  $("back").hidden = !side
  $("compare").hidden = side
  if (side) void drawSide()
}

$("plan").addEventListener("change", () => {
  fillSubjects()
  drawGrid()
})
$("subject").addEventListener("change", drawGrid)
$("overlay").addEventListener("change", () => ($("side").hidden ? drawGrid() : void drawSide()))
$("english").addEventListener("change", () => {
  if (!$("side").hidden) void drawSide()
  else if (selected) void drawDetail($("detail"), selected)
})
$("compare").addEventListener("click", () => show(true))
$("back").addEventListener("click", () => show(false))
fillSubjects()
drawGrid()
