// ワークルームの鳥（control-center/participants/Bird.tsx）: 参加済みで生きていない参加者の鳥は眠っている形（目を閉じ、zz の吹き出し）。準備中と、生きている参加者は眠らない
import { afterEach, expect, setSystemTime, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import {
  NO_AI_UI,
  NO_BRANCH,
  NO_CONTEXT_USE,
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
  room: { id: "r", name: "r", bird: "inko", createdAt: "t" },
  state: "ready",
  admin: false,
  participant: NO_OCCUPANT,
  model: NO_MODEL,
  branch: NO_BRANCH,
  aiUi: NO_AI_UI,
  calledAt: NOT_CALLED,
  wake: "none",
  requestedAt: NOT_REQUESTED,
  activity: "unknown",
  contextUse: NO_CONTEXT_USE,
  refreshable: false,
  pendingUpdate: "none",
  stalled: false,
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

test("停滞している生きた鳥は、眠っている鳥と同じに描き、乗せると動いていない分を出す。生きていない鳥は停滞の分を出さない", () => {
  setSystemTime(new Date(NOW))
  const store = createMatomezu({ controlCenter: CONTROL_CENTER.id, books: [], lang: "ja", plugins: BUILTIN_UI })
  const { container } = render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <Bird row={row({ calledAt: "2026-11-25T11:47:00.000Z", wake: "reaches", stalled: true })} />
    </MatomezuProvider>,
  )
  expect(container.querySelector("[data-asleep]")?.getAttribute("data-asleep")).toBe("true")
  expect(container.textContent).toContain("13 分、動きがありません")
  cleanup()
  expect(asleep(row({ stalled: true }))).toEqual({ marked: "true", zzz: true })
  expect(asleep(row({ calledAt: "2026-11-25T11:50:00.000Z", wake: "ended", stalled: true }))).toEqual({
    marked: "true",
    zzz: false,
    ended: true,
  })
})
