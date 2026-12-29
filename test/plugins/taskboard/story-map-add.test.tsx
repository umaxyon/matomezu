// ストーリーの地図の［＋ ストーリー］: 押すたびに、右の枠を空の未登録のストーリーカードで出し直す
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { PROJECT, type Project } from "../../../web/src/plugins/taskboard/project"
import { STORY } from "../../../web/src/plugins/taskboard/story"
import type { Story } from "../../../web/src/plugins/taskboard/story/story"
import { StoryMap } from "../../../web/src/plugins/taskboard/story/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider, useMatomezuState } from "../../../web/src/ui/store-context"
import { showFirstBook } from "../../support"

afterEach(cleanup)

function ShownMap() {
  const project = useMatomezuState(s => Object.values(s.records[PROJECT.id] ?? {})[0]) as Project
  const stories = useMatomezuState(s => s.records[STORY.id])
  return (
    <StoryMap project={project} stories={Object.values(stories ?? {}) as Story[]} tickets={[]} onShowStory={() => {}} />
  )
}

test("ストーリーを足したまま続けて［＋ ストーリー］を押すと、前の名前を残さず、触れて離れても足さない", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  showFirstBook(store)
  store.actions.perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" })
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <ShownMap />
    </MatomezuProvider>,
  )
  const names = () => Object.values(store.state.getState().records[STORY.id] ?? {}).map(s => (s as Story).name)
  const plus = () => screen.getByRole("button", { name: "ストーリー" })
  const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "ストーリー名" })
  fireEvent.click(plus())
  const fresh = field().value
  fireEvent.change(field(), { target: { value: "一つ目" } })
  fireEvent.blur(field())
  expect(names()).toEqual(["一つ目"])
  fireEvent.click(plus())
  expect(field().value).toBe(fresh)
  fireEvent.focus(field())
  fireEvent.blur(field())
  expect(names()).toEqual(["一つ目"])
})
