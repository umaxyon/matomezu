// ワークルームの鳥（control-center/participants/Bird.tsx）: 参加済みで生きていない参加者の鳥は眠っている形（目を閉じ、zz の吹き出し）。準備中と、生きている参加者は眠らない。
// 起きている空きの鳥は「…」の吹き出し、許可を待っている起きた鳥は「?」の吹き出し（右上の吹き出しは 1 つだけで、× ・zz・?・… の順に先に当たる物）
import { afterEach, expect, setSystemTime, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"
import {
  NO_AI_UI,
  NO_BRANCH,
  NO_CONTEXT_USE,
  NO_EFFORT,
  NO_MODEL,
  NO_OCCUPANT,
  NOT_CALLED,
  NOT_REQUESTED,
  type WorkroomRow,
} from "../../../web/src/plugins/base"
import { CONTROL_CENTER } from "../../../web/src/plugins/control-center"
import { Bird } from "../../../web/src/plugins/control-center/participants/Bird"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(() => {
  cleanup()
  setSystemTime()
})

const NOW = "2026-11-25T12:00:00.000Z"
const row = (over: Partial<WorkroomRow>): WorkroomRow => ({
  room: { id: "r", name: "r", bird: "@matomezu/base:bird-kind-inko", createdAt: "t" },
  state: "ready",
  admin: false,
  participant: NO_OCCUPANT,
  model: NO_MODEL,
  effort: NO_EFFORT,
  branch: NO_BRANCH,
  repository: "unknown",
  aiUi: NO_AI_UI,
  calledAt: NOT_CALLED,
  wake: "none",
  requestedAt: NOT_REQUESTED,
  activity: "unknown",
  contextUse: NO_CONTEXT_USE,
  refreshModes: [],
  pendingUpdate: "none",
  stalled: false,
  waitingWakes: 0,
  askingPermission: false,
  toolDenied: false,
  workingUnreached: false,
  ...over,
})

// 鳥を描き、眠っているか（data-asleep と zz の吹き出し。会話が終わった × の吹き出しは ended）
function asleep(r: WorkroomRow): { marked: string | null; zzz: boolean; ended?: true } {
  const store = createMatomezu({ controlCenter: CONTROL_CENTER.id, books: [], lang: "ja", plugins: BUILTIN_UI })
  const { container } = render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <Bird row={r} />
    </MatomezuProvider>,
  )
  const wrap = container.querySelector("[data-asleep]")
  const text = wrap?.textContent ?? ""
  return {
    marked: wrap?.getAttribute("data-asleep") ?? null,
    zzz: text.includes("zz"),
    ...(text.includes("×") ? { ended: true as const } : {}),
  }
}

test("参加済みで、呼ばれてから参加の有効時間を過ぎ、起こす知らせを渡せる matomezu watch も無ければ眠っている", () => {
  setSystemTime(new Date(NOW))
  expect(asleep(row({ calledAt: "2026-11-25T10:00:00.000Z" }))).toEqual({ marked: "true", zzz: true })
  expect(asleep(row({}))).toEqual({ marked: "true", zzz: true })
})

test("通り道が切れて戻らない（lost）鳥は、最近呼ばれていても眠っている。会話が終わった（ended）鳥は、zz でなく × の吹き出し", () => {
  setSystemTime(new Date(NOW))
  expect(asleep(row({ calledAt: "2026-11-25T11:50:00.000Z", wake: "lost" }))).toEqual({ marked: "true", zzz: true })
  expect(asleep(row({ calledAt: "2026-11-25T11:50:00.000Z", wake: "ended" }))).toEqual({
    marked: "true",
    zzz: false,
    ended: true,
  })
  expect(asleep(row({ state: "preparing", wake: "ended" }))).toEqual({ marked: "false", zzz: false })
})

test("最近呼ばれた・matomezu watch がつながっている・準備中の鳥は眠らない", () => {
  setSystemTime(new Date(NOW))
  expect(asleep(row({ calledAt: "2026-11-25T11:50:00.000Z" }))).toEqual({ marked: "false", zzz: false })
  expect(asleep(row({ calledAt: "2026-11-25T10:00:00.000Z", wake: "reaches" }))).toEqual({
    marked: "false",
    zzz: false,
  })
  expect(asleep(row({ state: "preparing" }))).toEqual({ marked: "false", zzz: false })
})

test("様子の分からない行（ビジターの窓）は、鳥も空室の丸も描かない", () => {
  const store = createMatomezu({ controlCenter: CONTROL_CENTER.id, books: [], lang: "ja", plugins: BUILTIN_UI })
  const { container } = render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <Bird row={row({ state: "unknown" })} />
    </MatomezuProvider>,
  )
  expect(container.innerHTML).toBe("")
})

// 鳥を描き、右上の吹き出しの中身（無ければ none）と data-idle
function balloon(r: WorkroomRow): { text: string; idle: string | null } {
  const store = createMatomezu({ controlCenter: CONTROL_CENTER.id, books: [], lang: "ja", plugins: BUILTIN_UI })
  const { container } = render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <Bird row={r} />
    </MatomezuProvider>,
  )
  const wrap = container.querySelector("[data-asleep]")
  const text = wrap?.querySelector(":scope > [aria-hidden]")?.textContent ?? "none"
  const idle = wrap?.getAttribute("data-idle") ?? null
  cleanup()
  return { text, idle }
}

test("起きている空きの鳥は「…」の吹き出し（管理者の鳥は無し）。作業中・様子の分からない鳥は吹き出しなし。眠っている・会話が終わった空きの鳥は zz か × だけ", () => {
  setSystemTime(new Date(NOW))
  const awake = { calledAt: "2026-11-25T11:50:00.000Z" }
  expect(balloon(row({ ...awake, activity: "idle" }))).toEqual({ text: "…", idle: "true" })
  expect(balloon(row({ ...awake, activity: "idle", admin: true }))).toEqual({ text: "none", idle: "false" })
  expect(balloon(row({ ...awake, activity: "working" }))).toEqual({ text: "none", idle: "false" })
  expect(balloon(row({ ...awake, activity: "unknown" }))).toEqual({ text: "none", idle: "false" })
  expect(balloon(row({ activity: "idle" }))).toEqual({ text: "zz", idle: "false" })
  expect(balloon(row({ ...awake, wake: "ended", activity: "idle" }))).toEqual({ text: "×", idle: "false" })
  expect(balloon(row({ ...awake, state: "preparing", activity: "idle" }))).toEqual({ text: "none", idle: "false" })
})

test("空室の丸には「…」を付けない", () => {
  const store = createMatomezu({ controlCenter: CONTROL_CENTER.id, books: [], lang: "ja", plugins: BUILTIN_UI })
  const { container } = render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <Bird row={row({ state: "empty", activity: "idle" })} />
    </MatomezuProvider>,
  )
  expect(container.textContent).toBe("")
})

test("停滞している生きた鳥は、眠っている鳥と同じに描き、乗せると動いていない分を出す。生きていない鳥は停滞の分を出さない", () => {
  setSystemTime(new Date(NOW))
  const store = createMatomezu({ controlCenter: CONTROL_CENTER.id, books: [], lang: "ja", plugins: BUILTIN_UI })
  const { container } = render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <Bird row={row({ calledAt: "2026-11-25T11:47:00.000Z", wake: "reaches", stalled: true })} />
    </MatomezuProvider>,
  )
  const bird = container.querySelector("[data-asleep]")
  expect(bird?.getAttribute("data-asleep")).toBe("true")
  if (bird) fireEvent.pointerEnter(bird)
  expect(document.body.textContent).toContain("13分動きなし")
  cleanup()
  expect(asleep(row({ stalled: true }))).toEqual({ marked: "true", zzz: true })
  expect(asleep(row({ calledAt: "2026-11-25T11:50:00.000Z", wake: "ended", stalled: true }))).toEqual({
    marked: "true",
    zzz: false,
    ended: true,
  })
})

test("未配達のメッセージ（AI 未達）がある参加済みの鳥は、右下に数の丸を出す。10 以上は 9+、準備中と 0 は出さない", () => {
  const badge = (r: WorkroomRow): string | null => {
    const store = createMatomezu({ controlCenter: CONTROL_CENTER.id, books: [], lang: "ja", plugins: BUILTIN_UI })
    const { container } = render(
      <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
        <Bird row={r} />
      </MatomezuProvider>,
    )
    const text = container.querySelector("[data-asleep]")?.textContent?.match(/\d+\+?/)?.[0] ?? null
    cleanup()
    return text
  }
  expect(badge(row({ waitingWakes: 3 }))).toBe("3")
  expect(badge(row({ waitingWakes: 12 }))).toBe("9+")
  expect(badge(row({ waitingWakes: 0 }))).toBeNull()
  expect(badge(row({ state: "preparing", waitingWakes: 3 }))).toBeNull()
})

test("数の丸の吹き出しは、件数と、AI の UI に合わせた声をかける場所を出す", () => {
  const tip = (r: WorkroomRow): string => {
    const store = createMatomezu({ controlCenter: CONTROL_CENTER.id, books: [], lang: "ja", plugins: BUILTIN_UI })
    const { container } = render(
      <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
        <Bird row={r} />
      </MatomezuProvider>,
    )
    fireEvent.pointerEnter(within(container).getByText(/^\d+\+?$/))
    const text = document.body.textContent ?? ""
    cleanup()
    return text
  }
  expect(tip(row({ waitingWakes: 12, aiUi: "terminal" }))).toContain(
    "未配達のメッセージ 12 通AI のターミナルに声をかけてください",
  )
  expect(tip(row({ waitingWakes: 3, aiUi: "desktop" }))).toContain("AI のアプリに声をかけてください")
  expect(tip(row({ waitingWakes: 3 }))).toContain("AI に声をかけてください")
})

test("許可を待っている起きた鳥は、右上に「?」の吹き出し（管理者の鳥にも。空きの「…」より先）。眠っている・会話が終わった・準備中の鳥は出さない", () => {
  setSystemTime(new Date(NOW))
  const awake = { calledAt: "2026-11-25T11:50:00.000Z", askingPermission: true }
  expect(balloon(row({ ...awake, activity: "working" })).text).toBe("?")
  expect(balloon(row({ ...awake, activity: "working", admin: true })).text).toBe("?")
  expect(balloon(row({ ...awake, activity: "idle" }))).toEqual({ text: "?", idle: "true" })
  expect(balloon(row({ askingPermission: true })).text).toBe("zz")
  expect(balloon(row({ ...awake, wake: "ended" })).text).toBe("×")
  expect(balloon(row({ ...awake, state: "preparing" })).text).toBe("none")
})

test("許可を待っている鳥に乗せると、許可を待っていることと、AI の UI に合わせた答える場所を出す。未配達の数の丸とも並ぶ", () => {
  setSystemTime(new Date(NOW))
  const tip = (r: WorkroomRow): string => {
    const store = createMatomezu({ controlCenter: CONTROL_CENTER.id, books: [], lang: "ja", plugins: BUILTIN_UI })
    const { container } = render(
      <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
        <Bird row={r} />
      </MatomezuProvider>,
    )
    const bird = container.querySelector("[data-asleep]")
    if (bird) fireEvent.pointerEnter(bird)
    const text = document.body.textContent ?? ""
    cleanup()
    return text
  }
  const asking = { calledAt: "2026-11-25T11:50:00.000Z", askingPermission: true }
  expect(tip(row({ ...asking, aiUi: "terminal" }))).toContain(
    "ツールの許可を待っていますAI のターミナルで答えてください",
  )
  expect(tip(row({ ...asking, aiUi: "desktop" }))).toContain("AI のアプリで答えてください")
  expect(tip(row(asking))).toContain("AI に答えてください")
  expect(tip(row({ ...asking, askingPermission: false }))).not.toContain("ツールの許可を待っています")
  expect(tip(row({ ...asking, waitingWakes: 2 }))).toContain("2")
})

test("断られて止まった起きた鳥は、右上に「!」の吹き出しを添え、乗せるとその事と許せる場所を出す。眠っている鳥は zz、許可を待っている鳥は「?」が先", () => {
  setSystemTime(new Date(NOW))
  const denied = { calledAt: "2026-11-25T11:50:00.000Z", toolDenied: true, aiUi: "terminal" as const }
  expect(balloon(row({ ...denied, activity: "idle" })).text).toBe("!")
  expect(balloon(row({ ...denied, askingPermission: true })).text).toBe("?")
  expect(balloon(row({ toolDenied: true })).text).toBe("zz")
  const store = createMatomezu({ controlCenter: CONTROL_CENTER.id, books: [], lang: "ja", plugins: BUILTIN_UI })
  const { container } = render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <Bird row={row(denied)} />
    </MatomezuProvider>,
  )
  const bird = container.querySelector("[data-asleep]")
  if (bird) fireEvent.pointerEnter(bird)
  expect(document.body.textContent).toContain("自動モードに断られて停止AI端末を確認下さい")
})

test("起こす知らせの通り道が切れていても、ターンの途中で最近動いた鳥は眠らず、鈴に斜線の印。10 分動きが無ければ zz、許可待ちは「?」が先、終わった会話は ×", () => {
  setSystemTime(new Date(NOW))
  const store = createMatomezu({ controlCenter: CONTROL_CENTER.id, books: [], lang: "ja", plugins: BUILTIN_UI })
  const look = (r: WorkroomRow) => {
    const { container } = render(
      <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
        <Bird row={r} />
      </MatomezuProvider>,
    )
    const bird = container.querySelector("[data-asleep]")
    if (bird) fireEvent.pointerEnter(bird)
    const got = {
      asleep: bird?.getAttribute("data-asleep"),
      bell: bird?.querySelector(":scope > [aria-hidden] > svg") != null,
      tip: (document.body.textContent ?? "").includes("作業中です。知らせは届いていません"),
    }
    cleanup()
    return got
  }
  const working = { calledAt: "2026-11-25T11:55:00.000Z", wake: "lost" as const, workingUnreached: true }
  expect(look(row(working))).toEqual({ asleep: "false", bell: true, tip: true })
  expect(look(row({ ...working, calledAt: "2026-11-25T11:49:00.000Z" }))).toEqual({
    asleep: "true",
    bell: false,
    tip: false,
  })
  expect(balloon(row({ ...working, askingPermission: true })).text).toBe("?")
  expect(balloon(row({ ...working, wake: "ended", workingUnreached: false })).text).toBe("×")
})
