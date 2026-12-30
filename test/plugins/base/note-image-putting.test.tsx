// 伝言に画像を置いている間: 置き終えるまで送れず、置き終える前に閉じたか、ほかの物に書き始めたら、その画像は足さない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react"
import type { NO_STATE } from "../../../web/src/core/def/plugin-state"
import { screenOfStage } from "../../../web/src/core/window"
import { NOTE_STAND } from "../../../web/src/plugins/base/note"
import type { NoteStandState } from "../../../web/src/plugins/base/note/note-stand"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import { pasteImages, slowAssets } from "../../image-putting"
import { drawingPage, testBook } from "../../lineup"
import { renderScreen } from "../../screen"
import { joinedWorkroom } from "../../support"

afterEach(cleanup)

const IMAGE = "1".padStart(64, "0")
const SEND = "@matomezu/base:note-send"

// 箱 a・b のあるページで、a に伝言を書き、画像を 1 枚置き始めた様子。finish で置き終える（ok が偽なら置けない）
function putting() {
  let finish = (_ok: boolean) => {}
  const store = renderScreen({
    assetsHost: {
      put: bytes =>
        new Promise(done => {
          finish = ok =>
            done(
              ok
                ? { ok: true, asset: IMAGE, mime: bytes.type, width: 1, height: 1 }
                : { ok: false, reason: "too-large" },
            )
        }),
      url: id => `memory:${id}`,
    },
  })
  const place = (x: number) => {
    const done = store.actions.perform(
      "@matomezu/paper:item-place",
      { item: "@matomezu/box:shape-nest-box", at: { x, y: 40 } },
      { page: "p1" },
    )
    return done.ok ? (done.result as { item: string }).item : ""
  }
  let [a, b] = ["", ""]
  act(() => {
    a = place(40)
    b = place(400)
    joinedWorkroom(store)
  })
  const stand = () => {
    const state = store.state.getState()
    return pluginValueOf(state.pluginValues, screenOfStage(state.window, "s1")!.id, NOTE_STAND) as
      | NoteStandState
      | typeof NO_STATE
      | undefined
  }
  const tell = (item: string) => act(() => void store.actions.command("s1", "@matomezu/base:tell-ai", item))
  const area = () => screen.getByRole("textbox", { name: "伝言", hidden: true })
  const paste = () => {
    const files = [new File([new Uint8Array([1])], "shot.png", { type: "image/png" })]
    fireEvent.paste(area(), { clipboardData: { getData: () => "", files } })
  }
  tell(a)
  fireEvent.change(area(), { target: { value: "見て" } })
  paste()
  const send = () => {
    let done = false
    act(() => {
      done = store.actions.command("s1", SEND)
    })
    return done
  }
  // 置き場の答えを返し、続きの処理が済むまで待つ
  const settle = async (ok = true) => {
    finish(ok)
    await new Promise(done => setTimeout(done))
  }
  const notes = () => store.state.getState().annotations.p1 ?? []
  return { store, a, b, stand, tell, area, send, notes, paste, finish: settle }
}

test("画像を置き終えるまで伝言を送れず、置き終えたら画像を添えて送れる", async () => {
  const { send, notes, finish } = putting()
  const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "伝言", hidden: true })
  expect(button().disabled).toBe(true)
  expect(send()).toBe(false)
  expect(notes()).toEqual([])
  await finish()
  await waitFor(() => expect(button().disabled).toBe(false))
  expect(send()).toBe(true)
  expect(notes().map(n => n.props)).toMatchObject([{ text: "見て", images: [IMAGE] }])
})

test("画像を置けなかったら、画像なしで送れる", async () => {
  const { send, notes, finish } = putting()
  await finish(false)
  expect(send()).toBe(true)
  expect(notes()).toHaveLength(1)
})

test("置き終える前に Esc で閉じたら、置き終えても伝言は戻らない", async () => {
  const { stand, area, finish } = putting()
  fireEvent.keyDown(area(), { key: "Escape" })
  const closed = stand()
  await finish()
  expect(stand()).toEqual(closed)
  expect(screen.queryByRole("textbox", { name: "伝言", hidden: true })).toBeNull()
})

test("置き終える前にほかの物に書き始めたら、画像をそちらに足さない。同じ物に書き直しても足さない", async () => {
  for (const next of ["a", "b"] as const) {
    const at = putting()
    at.tell(at[next])
    await at.finish()
    expect(at.stand()).toMatchObject({ anchors: [at[next]], text: "" })
    expect(at.stand()).not.toHaveProperty("images")
    cleanup()
  }
})

test("付けた伝言を直しているときも、画像を置き終えるまで再送できず、閉じたら書き直しは戻らない", async () => {
  const { store, stand, area, send, notes, paste, finish } = putting()
  await finish()
  send()
  const open = () =>
    act(() => void store.actions.command("s1", "@matomezu/base:note-open", { note: notes()[0]!.id, page: "p1" }))
  open()
  fireEvent.change(area(), { target: { value: "直した" } })
  paste()
  expect(send()).toBe(false)
  fireEvent.keyDown(area(), { key: "Escape" })
  const closed = stand()
  await finish()
  expect(stand()).toEqual(closed)
})

// 箱のあるページ p1 と、ほかのページ p2 のブックで、箱に伝言を書き始める。画像は finishAll を呼ぶまで置き終えない
function slowNote() {
  const { assetsHost, finishAll } = slowAssets()
  const store = renderScreen({
    books: [testBook("b1", "図", [drawingPage("p1", { title: "一" }), drawingPage("p2", { title: "二" })])],
    assetsHost,
  })
  let box = ""
  act(() => {
    const done = store.actions.perform(
      "@matomezu/paper:item-place",
      { item: "@matomezu/box:shape-nest-box", at: { x: 40, y: 40 } },
      { page: "p1" },
    )
    box = done.ok ? (done.result as { item: string }).item : ""
    joinedWorkroom(store)
  })
  act(() => void store.actions.command("s1", "@matomezu/base:tell-ai", box))
  const area = () => screen.getByRole("textbox", { name: "伝言", hidden: true })
  const images = () => {
    const state = store.state.getState()
    const stand = pluginValueOf(state.pluginValues, screenOfStage(state.window, "s1")!.id, NOTE_STAND)
    return (stand as NoteStandState).images ?? []
  }
  // ページ p2 へ移って p1 に戻る
  const leaveAndReturn = () => {
    act(() => store.actions.openPage("s1", "p2"))
    expect(screen.queryByRole("textbox", { name: "伝言", hidden: true })).toBeNull()
    act(() => store.actions.openPage("s1", "p1"))
  }
  return { store, area, finishAll, images, leaveAndReturn }
}

test("置いている途中でほかのページへ移って戻っても、3 枚を超えて足せない", async () => {
  const { area, finishAll, images, leaveAndReturn } = slowNote()
  pasteImages(area(), 3)
  leaveAndReturn()
  expect(screen.queryByRole("button", { name: "添付＋", hidden: true })).toBeNull()
  pasteImages(area(), 3)
  expect(screen.queryByText("画像は 3 枚までです")).not.toBeNull()
  await finishAll()
  expect(images()).toHaveLength(3)
})

test("付けた伝言を直しているときも、移って戻って 3 枚を超えて足せない", async () => {
  const { store, area, finishAll, images, leaveAndReturn } = slowNote()
  fireEvent.change(area(), { target: { value: "見て" } })
  act(() => void store.actions.command("s1", SEND))
  const note = store.state.getState().annotations.p1![0]!.id
  act(() => void store.actions.command("s1", "@matomezu/base:note-open", { note, page: "p1" }))
  pasteImages(area(), 3)
  leaveAndReturn()
  pasteImages(area(), 3)
  expect(screen.queryByText("画像は 3 枚までです")).not.toBeNull()
  await finishAll()
  expect(images()).toHaveLength(3)
})
