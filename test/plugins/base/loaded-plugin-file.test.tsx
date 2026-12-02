// プラグインが配る JSON のファイルを描く所から読むフック（base の useLoadedPluginFile）: 読み終えるまで NOT_LOADED、配れなければ NO_PLUGIN_FILE、
// 読めたら parse した中身（同じファイルと parse は 1 度だけ parse する）。形が合わなければ描くときに E424 を投げる
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render, screen } from "@testing-library/react"
import { Component, type ReactNode } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { NO_PLUGIN_FILE, NOT_LOADED, useLoadedPluginFile } from "../../../web/src/plugins/base/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(cleanup)

let parsed = 0
const parseCount = (json: unknown): number => {
  parsed++
  if (typeof json !== "object" || json === null || !("n" in json) || typeof json.n !== "number")
    throw new Error("shape")
  return json.n
}

function Shown({ path }: { path: string }) {
  const v = useLoadedPluginFile("@matomezu/emoji", path, parseCount)
  return <span>{v === NOT_LOADED ? "loading" : v === NO_PLUGIN_FILE ? "none" : `n=${v}`}</span>
}

class Caught extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: "" }
  static getDerivedStateFromError(e: Error) {
    return { error: e.message }
  }
  render() {
    return this.state.error ? <span>failed: {this.state.error}</span> : this.props.children
  }
}

function setup(files: Record<string, unknown>, served = true) {
  const waits: (() => void)[] = []
  // host-client と同じく、同じファイルには同じ Promise を返す
  const reads = new Map<string, Promise<unknown>>()
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: [...BUILTIN_UI],
    pluginFilesHost: {
      url: (_plugin, path) => (served ? `files/${path}` : ""),
      read: (_plugin, path) => {
        const known = reads.get(path) ?? new Promise(resolve => waits.push(() => resolve(files[path])))
        reads.set(path, known)
        return known
      },
    },
  })
  const view = (path: string) => (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <Caught>
        <Shown path={path} />
        <Shown path={path} />
      </Caught>
    </MatomezuProvider>
  )
  return { waits, view }
}

test("読み終えるまで NOT_LOADED、読めたら parse した中身。同じファイルを描く 2 か所でも 1 度だけ parse する", async () => {
  parsed = 0
  const { waits, view } = setup({ "a.json": { n: 3 } })
  render(view("a.json"))
  expect(screen.getAllByText("loading")).toHaveLength(2)
  await act(async () => {
    for (const w of waits) w()
  })
  expect(screen.getAllByText("n=3")).toHaveLength(2)
  expect(parsed).toBe(1)
})

test("この窓が配れなければ NO_PLUGIN_FILE（読みに行かない）", () => {
  const { waits, view } = setup({}, false)
  render(view("a.json"))
  expect(screen.getAllByText("none")).toHaveLength(2)
  expect(waits).toHaveLength(0)
})

test("形が parse に合わなければ、描くときに E424 を投げる", async () => {
  const { waits, view } = setup({ "b.json": { n: "x" } })
  render(view("b.json"))
  const quiet = console.error
  console.error = () => {}
  try {
    await act(async () => {
      for (const w of waits) w()
    })
  } finally {
    console.error = quiet
  }
  expect(screen.getByText(/failed: .*E424|failed: could not read the file b\.json/)).toBeTruthy()
})
