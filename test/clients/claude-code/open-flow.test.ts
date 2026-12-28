// Claude Desktop の文を入力する所の下の鳥から、matomezu を横で開く流れ（open-flow.ts）
import { expect, test } from "bun:test"
import {
  type Choice,
  keptAnswer,
  openBeside,
  openedTab,
  type Ports,
  readChoice,
  reopenBeside,
} from "../../../clients/claude-code/hooks/open-flow"

const URL = "http://127.0.0.1:5300/"
const tab = (tabId: string, origin: string, isActive = false) => ({ tabId, origin, isActive })
// 内蔵ブラウザの tabs_context の返事の形（Claude Desktop で 2026-12-27 に確かめた。JSON の後ろに 1 行付く）
const listed = (...tabs: object[]) => [
  {
    type: "text",
    text: `${JSON.stringify({ browserOpen: true, tabs }, null, 2)}\nThe Browser pane is currently hidden.`,
  },
]

function app(tabs: unknown, choice: Choice | null = { running: true, url: URL }, broken = "") {
  const calls: string[] = []
  const ports: Ports = {
    choose: async start => {
      calls.push(`choose ${start}`)
      return choice
    },
    done: async tools => {
      calls.push(`done ${tools}`)
    },
    tool: async ({ tool, ...args }) => {
      const name = tool.split("__").at(-1)!
      calls.push([name, ...Object.values(args)].join(" "))
      if (name === broken) throw new Error("denied")
      return name === "tabs_context" ? tabs : "ok"
    },
  }
  return { ports, calls }
}

test("常駐が字を答えなければ前の字を、立っていなければ全部を、前のまま覚えておく", () => {
  const last = { show: true, words: { open: "matomezu を開く" } }
  expect(keptAnswer({ running: true, show: true, words: {} }, last)).toEqual(last)
  expect(keptAnswer({ running: true, show: true, words: { open: "Open matomezu" } }, last).words).toEqual({
    open: "Open matomezu",
  })
  expect(keptAnswer({ running: false }, last)).toEqual(last)
  // ボタンを知らない古い常駐
  expect(keptAnswer({ running: true, show: false }, last)).toEqual({ show: false, words: last.words })
})

test("開いているタブを、名前の書き方が違っても見つけ、前に出ている物を先に選ぶ", () => {
  const tabs = listed(
    tab("other", "http://127.0.0.1:5301", true),
    tab("a", "http://localhost:5300"),
    tab("b", "http://[::1]:5300", true),
  )
  expect(openedTab(tabs, URL)).toBe("b")
  expect(openedTab(tabs[0]!.text, URL)).toBe("b")
  expect(openedTab(listed(tab("a", "http://localhost:5300")), URL)).toBe("a")
})

test("ほかのページと、読めない一覧は、開いているタブと見ない", () => {
  for (const said of [
    listed(tab("a", "https://127.0.0.1:5300"), tab("b", "http://example.com:5300"), tab("c", "null")),
    listed({ tabId: 1, origin: URL }, null as never),
    [{ type: "text", text: "No tabs {" }],
    [null],
    undefined,
    "",
  ])
    expect(openedTab(said, URL)).toBeNull()
})

test("開いていなければ新しいタブで開き、開いていれば読み直さずに前に出す", async () => {
  const fresh = app(listed(tab("x", "https://example.com", true)))
  expect(await openBeside(fresh.ports)).toEqual({ kind: "closed" })
  expect(fresh.calls).toEqual(["choose true", "tabs_context", `preview_start ${URL}`, "show_pane preview", "done 2"])
  const open = app(listed(tab("m", "http://127.0.0.1:5300")))
  expect(await openBeside(open.ports)).toEqual({ kind: "fronted", tab: "m" })
  expect(open.calls).toEqual(["choose true", "tabs_context", "tabs_select m", "show_pane preview", "done 2"])
})

test("開き直すのは、前に出したタブがまだ matomezu のときだけ。違えば、新しいタブで開く", async () => {
  const still = app(listed(tab("m", "http://127.0.0.1:5300")))
  expect(await reopenBeside(still.ports, "m")).toEqual({ kind: "closed" })
  expect(still.calls).toContain(`navigate ${URL} m`)
  for (const tabs of [listed(tab("m", "https://example.com")), listed()]) {
    const moved = app(tabs)
    await reopenBeside(moved.ports, "m")
    expect(moved.calls).toContain(`preview_start ${URL}`)
    expect(moved.calls.join()).not.toContain("navigate")
  }
})

test("AI がブラウザを使っている間は、ブラウザに触れない", async () => {
  const { ports, calls } = app(listed(), { running: true, url: URL, busy: true })
  expect(await openBeside(ports)).toEqual({ kind: "busy" })
  expect(calls).toEqual(["choose true"])
})

test("matomezu に届かない・ツールを断られたら、開けなかったと答える", async () => {
  expect(await openBeside(app(listed(), null).ports)).toEqual({ kind: "failed" })
  for (const [broken, done] of [
    ["tabs_context", "done 1"],
    ["preview_start", "done 2"],
  ] as const) {
    const { ports, calls } = app(listed(), undefined, broken)
    expect(await openBeside(ports)).toEqual({ kind: "failed" })
    expect(calls.at(-1)).toBe(done)
  }
})

test("パネルを切り替えられなくても、開けたタブの行を出す", async () => {
  const { ports } = app(listed(tab("m", "http://127.0.0.1:5300")), undefined, "show_pane")
  expect(await openBeside(ports)).toEqual({ kind: "fronted", tab: "m" })
})

test("open-choice の 1 行を読み、形が違えば捨てる", () => {
  expect(readChoice('{"running":false}')).toEqual({ running: false })
  for (const line of ["", "null", "{}", "reload", '{"running":"yes"}']) expect(readChoice(line)).toBeNull()
})
