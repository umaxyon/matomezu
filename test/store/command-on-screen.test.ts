// ステージから呼ぶコマンドの、スクリーンで呼ばれたときの定義（onScreen）: 同じ id を、ステージからはステージの定義で、ステージでない所からはスクリーンの定義で行う。
// スクリーンの定義は、レコードのアノテーションのアクションを行える。押す前の問いは、名乗った引数ならそのレコードで、分からなければスクリーンの toolsOn の答えで
import { expect, test } from "bun:test"
import { z } from "zod"
import { type Actor, USER, VISITOR } from "../../web/src/core/actor"
import { defineMessages } from "../../web/src/core/i18n/messages"
import { NO_RECORD } from "../../web/src/core/records"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { pluginKit } from "../../web/src/store/kit"
import { createMatomezuInstance } from "../../web/src/store/store"
import { SAMPLE_BOOKS } from "../sample-books"
import { joinedWorkroom, showFirstBook } from "../support"

const PROJECT = "@matomezu/taskboard:project"
const NOTE_ADD = "@matomezu/base:note-add"

type Perform = (id: string, args: unknown, on?: { record: string }) => { ok: boolean; result: Record<string, string> }
type Note = { workroom: string; anchors: string[]; text: string; removeOnRead: false }

function world(actor: Actor = USER) {
  const kit = pluginKit("k", defineMessages({ Shelf: { en: "Shelf", ja: "たな" }, Tell: { en: "Tell", ja: "伝える" } }))
  const shown = kit.definePluginStateOf<string>()({ id: "shown", scope: "screen" })
  const ran = kit.definePluginStateOf<string>()({ id: "ran", scope: "window" })
  const screen = kit.defineScreen({
    id: "shelf-screen",
    title: "Shelf",
    aiDescription: "A shelf.",
    props: z.strictObject({}),
    tools: "@matomezu/base:select-bird",
    shownToVisitors: true,
    toolsOn: read => {
      const id = read(shown)
      return typeof id === "string" && id !== "" ? { kind: PROJECT, id } : NO_RECORD
    },
  })
  // ステージからは開いているページの名前を書き、スクリーンからは引数の伝言を見せているプロジェクトに付ける
  const tell = kit.defineCommand(
    {
      id: "tell",
      title: "Tell",
      shownToVisitors: true,
      performs: [NOTE_ADD],
      permissionScope: "opened-page",
      readsSubjects: () => [PROJECT],
      run: (ctx, a, _note?: Note) => {
        a.updatePluginState(ran, () => `stage ${ctx.page === "none" ? "" : ctx.page.id}`)
      },
      when: () => true,
    },
    {
      run: (ctx, a, note) => {
        const project = ctx.pluginState(shown)
        if (typeof project !== "string") return
        if (!note) {
          a.updatePluginState(ran, () => "screen without a note")
          return
        }
        const done = a.perform(NOTE_ADD, note, { subject: PROJECT, record: project } as never)
        a.updatePluginState(ran, () => `screen ${done.ok} ${ctx.recordAnnotations(PROJECT, project).length}`)
      },
      when: () => true,
      performsWith: (ctx, note) => {
        const project = ctx.pluginState(shown)
        return typeof project === "string" && note
          ? [{ action: NOTE_ADD, args: note, on: { subject: PROJECT, record: project } }]
          : "unknown"
      },
    },
  )
  const keys = kit.defineKeyScope({ id: "shelf-keys", title: "Tell", commandsFrom: "screen" })
  const m = createMatomezuInstance({
    plugins: BUILTIN,
    added: [
      kit.plugin({
        pluginStates: [shown, ran],
        screens: [screen],
        commands: [tell],
        keyScopes: [keys],
        keys: [kit.defineKey({ id: "tell-t", key: "T", command: tell.id as never, scope: keys.id as never })],
      }),
    ],
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: SAMPLE_BOOKS,
    lang: "ja",
    actor,
  })
  showFirstBook(m)
  m.actions.openScreen("k:shelf-screen" as never, {} as never)
  const at = m.state.getState().window.screens.find(s => s.def === "k:shelf-screen")?.id ?? ""
  m.actions.makeScreenCurrent(at)
  const perform = m.actions.perform as unknown as Perform
  const project =
    actor === VISITOR
      ? ""
      : (perform("@matomezu/taskboard:project-add", { name: "P", prefix: "P-" }).result.project as string)
  m.setPluginState(shown.id, at, project)
  const lane = (
    m.state.getState().records[PROJECT]?.[project] as { lanes: { kind: string; id?: string }[] } | undefined
  )?.lanes.find(l => l.kind === "lane")?.id as string
  return { m, at, project, lane, tellId: tell.id as string }
}

// コマンドを呼ぶ（試しのプラグインのコマンドは CommandId に無いので、広げて呼ぶ）
const call = (m: ReturnType<typeof world>["m"], at: string, id: string, ...args: unknown[]): boolean =>
  (m.actions.command as unknown as (at: string, id: string, ...args: unknown[]) => boolean)(at, id, ...args)

const ranOf = (m: ReturnType<typeof world>["m"], id: string): unknown => m.state.getState().pluginValues.window[id]

test("同じ id を、ステージからはステージの定義で、スクリーンからはスクリーンの定義で行う（スクリーンではレコードのアノテーションに付ける）", () => {
  const { m, at, lane, project, tellId } = world()
  const room = joinedWorkroom(m)
  const stageId = "s1"
  expect(call(m, stageId, tellId)).toBe(true)
  expect(String(ranOf(m, "k:ran"))).toStartWith("stage ")
  const note = { workroom: room, anchors: [lane], text: "見て", removeOnRead: false }
  expect(call(m, at, tellId, note)).toBe(true)
  // 文脈は呼んだときの物なので、読めるのは付ける前のアノテーション
  expect(ranOf(m, "k:ran")).toBe("screen true 0")
  expect(m.state.getState().recordAnnotations[PROJECT]?.[project]).toHaveLength(1)
})

test("スクリーンの定義の問い: 名乗った引数はそのレコードで、分からなければ toolsOn の答えで問う。参加中の AI がいない・ビジターの窓では押せない", () => {
  const { m, at, lane, tellId } = world()
  const note = (workroom: string) => ({ workroom, anchors: [lane], text: "見て" })
  // 参加中の AI がいなければ（recipient-present）、引数が分からなくても、名乗っても押せない
  expect(call(m, at, tellId)).toBe(false)
  expect(call(m, at, tellId, note("nobody"))).toBe(false)
  const room = joinedWorkroom(m)
  expect(call(m, at, tellId, note(room))).toBe(true)
  // 見せているレコードが無ければ、道具を使わないので、引数の分からない問いは押せない
  m.setPluginState("k:shown", at, "")
  expect(call(m, at, tellId)).toBe(false)
  const visitor = world(VISITOR)
  expect(call(visitor.m, visitor.at, tellId)).toBe(false)
})

test("スクリーンから呼ぶコマンドの範囲のキーにも置け、スクリーンで効く", () => {
  const { m, tellId } = world()
  joinedWorkroom(m)
  expect(m.actions.pressKey("T", ["k:shelf-keys"])).toBe(true)
  expect(ranOf(m, "k:ran")).toBe("screen without a note")
  expect(tellId).toBe("k:tell")
})
