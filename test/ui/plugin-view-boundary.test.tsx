import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, render, screen } from "@testing-library/react"
import { definePageType } from "../../web/src/core/def/page-type"
import { definePresentation } from "../../web/src/core/def/presentation"
import { HOME_ID } from "../../web/src/core/folders"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { createBookIn } from "../../web/src/plugins/base"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../web/src/plugins/ui"
import { createMatomezu } from "../../web/src/store/create"
import { defineDialog } from "../../web/src/store/dialogs"
import { definePlugin } from "../../web/src/store/plugin"
import { defineWidget, placeAdded } from "../../web/src/ui/layout"
import { type AnyPluginUi, definePluginUi } from "../../web/src/ui/plugin"
import { guardView } from "../../web/src/ui/plugin-view-boundary"
import { MatomezuProvider } from "../../web/src/ui/store-context"
import { WindowRoot } from "../../web/src/ui/WindowRoot"
import { SAMPLE_BOOKS } from "../sample-books"
import { takeStoppedViews } from "../stopped-views"
import { showFirstBook } from "../support"

afterEach(cleanup)

const Boom = (): never => {
  throw new Error("boom")
}

function renderWith(plugin: AnyPluginUi, log?: (text: string, ...more: unknown[]) => void) {
  const plugins = [...BUILTIN_UI, plugin]
  const instance = createMatomezu({
    plugins,
    partial: true,
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: SAMPLE_BOOKS,
    lang: "ja",
    ...(log ? { log } : {}),
  })
  showFirstBook(instance)
  render(
    <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return instance
}

describe("描くときに投げたプラグインの物", () => {
  test("投げたウィジェットだけを止めて印を出し、同じスロットのほかのウィジェットと画面は描く", () => {
    const Ping = () => <p>ping</p>
    renderWith(
      definePluginUi(definePlugin({ id: "w" }), {
        widgets: [
          defineWidget({ id: "w:boom", slots: ["root"], place: "root", view: Boom }),
          defineWidget({ id: "w:ping", slots: ["root"], place: "root", view: Ping }),
        ],
      }),
    )
    expect(screen.getByText("ping")).toBeTruthy()
    expect(screen.getByText("⚠ 表示できません")).toBeTruthy()
    expect(screen.getByText("wでエラーが起きました")).toBeTruthy()
    expect(screen.getAllByRole("tablist").length).toBeGreaterThan(0)
    expect(takeStoppedViews()).toEqual([`matomezu: a plugin's view stopped: w widget w:boom: boom`])
  })

  test("投げたプレゼンテーションのビューだけを止めて印を出し、ページの外の画面は描く", () => {
    const look = definePresentation({ id: "notes:note" })
    const note = definePageType({
      id: "notes:note",
      version: 1,
      title: "@matomezu/drawing:Drawing",
      grouping: "none",
      paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "landscape" },
      items: { allowed: [] },
      actions: {},
      theme: "@matomezu/base:standard",
      themeTypes: ["@matomezu/base:diagram"],
      presentation: look.id,
      tokens: [],
    })
    const instance = renderWith(
      definePluginUi(definePlugin({ id: "notes", pageTypes: [note], presentations: [look] }), {
        presentationViews: { "notes:note": { view: Boom } },
      }),
    )
    act(() => {
      createBookIn(instance, "s1", { into: HOME_ID, title: "メモ", page: { type: "notes:note" } as never })
    })
    expect(screen.getByText("notesでエラーが起きました")).toBeTruthy()
    expect(screen.getAllByRole("tablist").length).toBeGreaterThan(0)
    expect(takeStoppedViews()).toEqual([`matomezu: a plugin's view stopped: notes presentation notes:note: boom`])
  })

  test("投げたダイアログはすぐ閉じる", () => {
    const instance = renderWith(
      definePluginUi(definePlugin({ id: "w", dialogs: [defineDialog({ id: "w:shot" })] }), {
        dialogViews: { "w:shot": Boom },
      }),
    )
    act(() => instance.actions.openDialog("s1", "w:shot" as never, undefined as never))
    expect(instance.state.getState().dialog).toBeNull()
    expect(takeStoppedViews()).toEqual([`matomezu: a plugin's view stopped: w dialog w:shot: boom`])
  })

  test("止めた事は、インスタンスに渡した log に残す", () => {
    const lines: string[] = []
    renderWith(
      definePluginUi(definePlugin({ id: "w" }), {
        widgets: [defineWidget({ id: "w:boom", slots: ["root"], place: "root", view: Boom })],
      }),
      (text, error) => lines.push(`${text}: ${(error as Error).message}`),
    )
    expect(lines).toEqual([`matomezu: a plugin's view stopped: w widget w:boom: boom`])
  })

  test("止めたときは、受け取った物から決めた物を描く", () => {
    const View = guardView(
      { plugin: "w", kind: "connector", id: "w:line" },
      Boom as (p: { label: string }) => never,
      p => <p>{p.label}</p>,
    )
    render(<View label="shapes" />)
    expect(screen.getByText("shapes")).toBeTruthy()
    expect(takeStoppedViews()).toEqual([`matomezu: a plugin's view stopped: w connector w:line: boom`])
  })
})
