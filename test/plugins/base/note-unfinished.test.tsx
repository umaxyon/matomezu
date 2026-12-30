// 伝言の書きかけ: スタンドを開いたまま別のページやスクリーンへ移っても書きかけ置き場に残り、読み直した窓で同じ物に書き始めると戻る。
// 移っている間にほかの物に書き始めたら、置き換わった書きかけは残らない。スタンドを閉じても残らない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen } from "@testing-library/react"
import type { Unfinished } from "../../../web/src/core/unfinished"
import { currentStageOf, stagesDefOf } from "../../../web/src/core/window"
import { kit } from "../../../web/src/plugins/base/kit"
import { renderScreen } from "../../screen"
import { joinedWorkroom, showCenter } from "../../support"

afterEach(cleanup)

const area = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "伝言", hidden: true })
const write = (text: string) => fireEvent.change(area(), { target: { value: text } })

// ブック b1 のページ p1 と b2 のページ b2-p1 に箱が 1 つずつある窓。運んだ書きかけ unfinished で始める
function opened(unfinished: readonly Unfinished[] = []) {
  const store = renderScreen({ unfinished })
  const place = (page: string) => {
    const done = store.actions.perform(
      "@matomezu/paper:item-place",
      { item: "@matomezu/box:shape-nest-box", at: { x: 40, y: 40 } },
      { page },
    )
    return done.ok ? (done.result as { item: string }).item : ""
  }
  let [here, there, workroom] = ["", "", ""]
  act(() => {
    here = place("p1")
    there = place("b2-p1")
    workroom = joinedWorkroom(store)
  })
  return {
    store,
    here,
    there,
    workroom,
    go: (book: string) => act(() => store.actions.openBook("s1", book)),
    tell: (item: string) => act(() => void store.actions.command("s1", "@matomezu/base:tell-ai", item)),
    texts: () => store.unfinishedToCarry().map(u => u.text),
  }
}

test("新しく書く伝言は、別のブックのページへ移っても残り、読み直した窓で同じページに書き始めると戻る", () => {
  const first = opened()
  first.tell(first.here)
  write("書きかけ")
  first.go("b2")
  expect(screen.queryByRole("textbox", { name: "伝言", hidden: true })).toBeNull()
  const carried = first.store.unfinishedToCarry()
  expect(carried).toEqual([{ plugin: kit.id, on: { page: "p1" }, form: "new-note", text: "書きかけ" }])
  cleanup()

  const second = opened(carried)
  second.go("b2")
  second.go("b1")
  second.tell(second.here)
  expect(area().value).toBe("書きかけ")
})

test("ステージの無いスクリーンへ移っても残る", () => {
  const { store, tell, here, texts } = opened()
  tell(here)
  write("書きかけ")
  act(() => showCenter(store))
  expect(texts()).toEqual(["書きかけ"])
})

test("付けた伝言を書き直している文も、別のページへ移っても残る", () => {
  const { store, here, workroom, go } = opened()
  act(() => {
    store.actions.perform(
      "@matomezu/base:note-add",
      { workroom, anchors: [here], text: "前の文", removeOnRead: false },
      { page: "p1" },
    )
  })
  const note = store.state.getState().annotations.p1![0]!.id
  act(() => void store.actions.command("s1", "@matomezu/base:note-open", { note, page: "p1" }))
  write("直した文")
  go("b2")
  expect(store.unfinishedToCarry()).toEqual([
    { plugin: kit.id, on: { page: "p1" }, form: `note:${note}`, text: "直した文" },
  ])
})

test("移ってから戻ると続きが書け、閉じると残らない", () => {
  const { tell, here, go, texts } = opened()
  tell(here)
  write("書きかけ")
  go("b2")
  go("b1")
  expect(area().value).toBe("書きかけ")
  write("続き")
  expect(texts()).toEqual(["続き"])
  fireEvent.keyDown(area(), { key: "Escape" })
  expect(texts()).toEqual([])
})

test("移った先でほかの物に書き始めたら、置き換わった書きかけは残らない", () => {
  const { tell, here, there, go, texts } = opened()
  tell(here)
  write("書きかけ")
  go("b2")
  tell(there)
  expect(texts()).toEqual([])
  write("別の伝言")
  expect(texts()).toEqual(["別の伝言"])
  fireEvent.keyDown(area(), { key: "Escape" })
  go("b1")
  tell(here)
  expect(area().value).toBe("")
})

test("別のページへ移って隠れた書きかけは、別のスクリーンで同じページに書き始めても入らない。元のスクリーンで戻ると続きが書ける", () => {
  const { store, tell, here, go, texts } = opened()
  tell(here)
  write("書きかけ")
  go("b2")
  act(() => void store.actions.openScreen(stagesDefOf(store.catalog.core), {}))
  const { screens, order } = store.state.getState().window
  const stage = currentStageOf(screens.find(s => s.id === order.at(-1))!)
  expect(stage).not.toBe("s1")
  act(() => store.actions.openBook(stage, "b1"))
  act(() => void store.actions.command(stage, "@matomezu/base:tell-ai", here))
  expect(area().value).toBe("")
  expect(texts()).toEqual(["書きかけ"])
  act(() => void store.actions.openBook(stage, "b2"))
  go("b1")
  expect(area().value).toBe("書きかけ")
})

test("書きかけのスタンドを出したまま別のスクリーンで同じページに書き始めても入らない。元のスクリーンには書きかけが残り、読み直しでも運ぶ", () => {
  const { store, tell, here, texts } = opened()
  tell(here)
  write("書きかけ")
  act(() => void store.actions.openScreen(stagesDefOf(store.catalog.core), {}))
  const { screens, order } = store.state.getState().window
  const stage = currentStageOf(screens.find(s => s.id === order.at(-1))!)
  act(() => store.actions.openBook(stage, "b1"))
  act(() => void store.actions.command(stage, "@matomezu/base:tell-ai", here))
  // スクリーンは開いた順に描かれる
  const areas = screen.getAllByRole<HTMLTextAreaElement>("textbox", { name: "伝言", hidden: true })
  expect(areas.map(a => a.value)).toEqual(["書きかけ", ""])
  expect(texts()).toEqual(["書きかけ"])
})
