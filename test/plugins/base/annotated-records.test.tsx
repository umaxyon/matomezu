// 描いている所のレコードのうち、アノテーションを描く物と購読を作るのは、その種類の物が付いているレコードだけ（付けば足し、外れれば外す）
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render, screen } from "@testing-library/react"
import { NO_STAGE } from "../../../web/src/core/stage"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { MARK } from "../../../web/src/plugins/base/mark"
import { NOTE } from "../../../web/src/plugins/base/note"
import { AnchorsProvider, useAnchorRef } from "../../../web/src/plugins/base/stand/anchor-context"
import { useAnnotatedRecordsHere, useRecordsHere } from "../../../web/src/plugins/base/stand/annotated-records"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { joinedWorkroom } from "../../support"

afterEach(cleanup)

const TICKET = "@matomezu/taskboard:ticket"

function Cards({ ids }: { ids: readonly string[] }) {
  const anchorRef = useAnchorRef()
  return ids.map(id => <div key={id} ref={anchorRef(id, { subject: TICKET, id })} />)
}

function Listed() {
  const lists = {
    here: useRecordsHere(),
    notes: useAnnotatedRecordsHere(NOTE.id),
    marks: useAnnotatedRecordsHere(MARK.id),
  }
  return Object.entries(lists).map(([name, records]) => (
    <output key={name} aria-label={name}>
      {records.map(r => r.id).join(",")}
    </output>
  ))
}

test("伝言の付いたレコードだけを、付いている間だけ挙げる。描いているレコードは、付いていなくても挙げる", () => {
  const store = createMatomezu({ plugins: BUILTIN_UI, controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja" })
  const workroom = joinedWorkroom(store)
  const perform = store.actions.perform as unknown as (
    id: string,
    args: unknown,
    on?: unknown,
  ) => { ok: boolean; result: Record<string, string> }
  const project = perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" }).result.project
  const add = (name: string) =>
    perform("@matomezu/taskboard:ticket-add", { project, name, lane: "unsorted" }).result.ticket as string
  const ids = [add("a"), add("b")]
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <AnchorsProvider place={{ stage: NO_STAGE, screen: "s1" }}>
        <Cards ids={ids} />
        <Listed />
      </AnchorsProvider>
    </MatomezuProvider>,
  )
  const list = (name: string) => screen.getByRole("status", { name }).textContent
  expect(list("here")?.split(",").sort()).toEqual([...ids].sort())
  expect(list("notes")).toBe("")
  let note = ""
  act(() => {
    const added = perform(
      "@matomezu/base:note-add",
      { workroom, text: "見て", anchors: [ids[1]], removeOnRead: false },
      { subject: TICKET, record: ids[1] },
    )
    expect(added).toMatchObject({ ok: true })
    note = added.result.note as string
  })
  expect(list("notes")).toBe(ids[1] as string)
  expect(list("marks")).toBe("")
  act(() => {
    expect(perform("@matomezu/base:note-remove", { note }, { subject: TICKET, record: ids[1] })).toMatchObject({
      ok: true,
    })
  })
  expect(list("notes")).toBe("")
})
