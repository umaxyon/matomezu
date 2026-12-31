// ストーリーの右の枠とチケットの名前の入力Form: 触らずに離れたら、開いている間にほかで変わった値を古い字に戻さない。
// 書いている間はストーリーに編集ロックを掛け、読み直して戻した書きかけの本文は、レコードが変わっても消えない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { type Unfinished, unfinishedKey } from "../../../web/src/core/unfinished"
import { recordLocksOf } from "../../../web/src/host-client/server-view"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { PROJECT, type Project } from "../../../web/src/plugins/taskboard/project"
import { STORY } from "../../../web/src/plugins/taskboard/story"
import { StorySide } from "../../../web/src/plugins/taskboard/story/StorySide"
import type { Story } from "../../../web/src/plugins/taskboard/story/story"
import { TicketNameField } from "../../../web/src/plugins/taskboard/ticket-screen/TicketFacts"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider, useMatomezuState } from "../../../web/src/ui/store-context"
import { showFirstBook } from "../../support"

afterEach(cleanup)

const POS = { x: 0, y: 0 }

function ShownSide() {
  const project = useMatomezuState(s => Object.values(s.records[PROJECT.id] ?? {})[0]) as Project
  const story = useMatomezuState(s => Object.values(s.records[STORY.id] ?? {})[0]) as Story | undefined
  return (
    <StorySide
      project={project}
      shown={story ? { kind: "story", story, tickets: [] } : { kind: "unregistered-card", pos: POS }}
      width={300}
      onShowBoard={() => {}}
      onAdded={() => {}}
      onDiscard={() => {}}
      tour={undefined as never}
    />
  )
}

// プロジェクトと、body があればストーリーを 1 つ足して、右の枠を出す（held は、読み直す前の窓から運ばれた書きかけの本文）
function shown({ body, held }: { body?: string; held?: string }) {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  showFirstBook(store)
  store.actions.perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" })
  const project = Object.keys(store.state.getState().records[PROJECT.id] ?? {})[0]!
  if (body !== undefined) store.actions.perform("@matomezu/taskboard:story-add", { project, name: "名前", body })
  let instance = store
  const story = () => Object.values(store.state.getState().records[STORY.id] ?? {})[0] as Story
  if (held !== undefined) {
    const at =
      body === undefined
        ? { on: { record: { kind: PROJECT.id, id: project } }, form: `new-story-body:${JSON.stringify(POS)}` }
        : { on: { record: { kind: STORY.id, id: story().id } }, form: "body" }
    const unfinished: Unfinished = { plugin: "@matomezu/taskboard", ...at, text: held }
    // 運ばれた書きかけは store を作るときに渡すが、その向け先の id は作ったあとに決まるので、戻す口だけを替える
    instance = {
      ...store,
      unfinishedToRestore: key => (key === unfinishedKey(unfinished) ? unfinished : store.unfinishedToRestore(key)),
    }
  }
  render(
    <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
      <ShownSide />
    </MatomezuProvider>,
  )
  const update = (args: { name?: string; body?: string; due?: string }) =>
    act(() => {
      store.actions.perform("@matomezu/taskboard:story-update", args, { record: story().id })
    })
  const locked = () => recordLocksOf(store.state.getState())
  return { story, update, locked }
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }))
const nameInput = () => screen.getByRole<HTMLInputElement>("textbox", { name: "ストーリー名" })
const bodyInput = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "本文" })

test("ストーリーの名前と本文の入力Form を、字を変えずに離れたら、開いている間にほかで変わった値を戻さない", () => {
  const { story, update } = shown({ body: "古い本文" })
  press("名前を編集")
  update({ name: "ほかで直した名前" })
  fireEvent.blur(nameInput())
  expect(story().name).toBe("ほかで直した名前")
  expect(screen.getByRole("heading", { name: "ほかで直した名前" })).toBeTruthy()
  press("本文を編集")
  update({ body: "ほかで直した本文" })
  fireEvent.blur(bodyInput())
  expect(story().body).toBe("ほかで直した本文")
})

test("ストーリーの名前か本文を書いている間は、そのストーリーに編集ロックを掛け、離れたら外す", () => {
  const { story, locked } = shown({ body: "本文" })
  expect(locked()).toEqual({})
  press("本文を編集")
  expect(locked()).toEqual({ [STORY.id]: [story().id] })
  fireEvent.blur(bodyInput())
  expect(locked()).toEqual({})
  press("名前を編集")
  expect(locked()).toEqual({ [STORY.id]: [story().id] })
})

test("読み直して戻したストーリーの書きかけの本文は、入力Form を開いて出し、ストーリーが変わっても消えず、離れると書く", () => {
  const { story, update } = shown({ body: "本文", held: "書きかけの本文" })
  expect(bodyInput().value).toBe("書きかけの本文")
  update({ due: "2027-01-05" })
  expect(bodyInput().value).toBe("書きかけの本文")
  fireEvent.blur(bodyInput())
  expect(story().body).toBe("書きかけの本文")
})

test("未登録のストーリーカードに書きかけの本文を戻してから名前を決めると、本文も付けて足す", () => {
  const { story } = shown({ held: "書きかけの本文" })
  fireEvent.change(nameInput(), { target: { value: "決めた名前" } })
  fireEvent.blur(nameInput())
  expect(story()).toMatchObject({ name: "決めた名前", body: "書きかけの本文" })
})

test("チケットの名前の入力Form を、字を変えずに離れたら、開いている間にほかで変わった名前を戻さない。変えたら書く", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const renamed: string[] = []
  const field = (name: string) => (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <TicketNameField name={name} canEdit onEditing={() => {}} onRename={next => renamed.push(next)} />
    </MatomezuProvider>
  )
  const input = () => screen.getByRole("textbox", { name: "チケットの名前" })
  const { rerender } = render(field("古い名前"))
  press("名前を編集")
  rerender(field("ほかで直した名前"))
  fireEvent.blur(input())
  expect(renamed).toEqual([])
  press("名前を編集")
  fireEvent.change(input(), { target: { value: "書いた名前" } })
  fireEvent.blur(input())
  expect(renamed).toEqual(["書いた名前"])
})
