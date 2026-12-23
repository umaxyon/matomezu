// 用語集・ワークフローのテストの状態: プロジェクトを 1 つ持ち、行って書いた物を重ねていく
import { expect } from "bun:test"
import { type Actor, USER } from "../web/src/core/actor"
import type { Annotation } from "../web/src/core/annotation"
import { performBulk } from "../web/src/core/bulk"
import { backyardIdOf } from "../web/src/core/folders"
import { type PerformedIn, performIn, type World } from "../web/src/core/perform-world"
import { recordAnnotationsIn } from "../web/src/core/record-annotation"
import { REMOVED, withCounters, withRecords } from "../web/src/core/records"
import { BUILTIN_CONTROL_CENTER } from "../web/src/plugins"
import { PROJECT_GLOSSARY } from "../web/src/plugins/project-glossary/glossary"
import { CORE_CATALOG, libraryWith } from "./support"

export const PROJECT_INFO = "@matomezu/taskboard:project-info"
export const G = (id: string) => `@matomezu/project-glossary:${id}`
export const ai = (room: string): Actor => ({ kind: "ai", workroom: { id: room } })
type Done = PerformedIn & {
  result?: Record<string, unknown>
  payloads?: readonly { to: object; text: string }[]
  hostMessages?: readonly { workroom: string; text: string }[]
}

const withRows = <T>(rows: Record<string, T>, changes: Record<string, unknown> | undefined) => {
  const next = { ...rows }
  for (const [id, row] of Object.entries(changes ?? {})) {
    if (row === REMOVED) delete next[id]
    else next[id] = row as T
  }
  return next
}

// プロジェクト情報のバックヤードの在る状態で、行って書いた物を重ねていく。ワークルーム a（管理者）・b と、プロジェクトを 1 つ作っておく
export function world() {
  const library = libraryWith([])
  const yards = Object.fromEntries(
    [PROJECT_INFO, "@matomezu/base:admin-book", "@matomezu/base:tickets-history"].map(b => [
      backyardIdOf(b),
      { folderRole: "backyard" as const, id: backyardIdOf(b), backyard: b, lineup: [] },
    ]),
  )
  let w: World = {
    pages: library.pages,
    folders: { ...library.folders, ...yards },
    settings: {},
    annotations: {},
    records: {},
    counters: {},
  }
  let n = 0
  // レコードのアノテーション（種類 → id → 並び）
  let notes: Record<string, Record<string, readonly Annotation[]>> = {}
  const act = (
    actor: Actor,
    action: string,
    args: unknown,
    on?: { record?: string; book?: string; page?: string; subject?: string },
  ) => {
    w = { ...w, recordAnnotations: recordAnnotationsIn(notes) }
    const done = performIn(w, action, args, on as never, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      newId: () => `n${++n}`,
      now: "2026-12-07T00:00:00.000Z",
      today: "2026-12-07",
      actor,
    }) as Done
    if (done.ok)
      w = {
        ...w,
        pages: withRows(w.pages, done.changes?.pages as Record<string, unknown> | undefined),
        folders: withRows(w.folders, done.changes?.folders as Record<string, unknown> | undefined),
        ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
        counters: withCounters(w.counters, done.counters),
        settings: done.settings ?? w.settings,
      }
    if (done.ok)
      for (const r of done.recordAnnotations ?? [])
        notes = { ...notes, [r.subject]: { ...notes[r.subject], [r.id]: r.annotations } }
    return done
  }
  const room = (name: string) =>
    act(USER, "@matomezu/base:workroom-add", { name, bird: "@matomezu/base:bird-kind-inko" }).result?.workroom as string
  const a = room("a")
  const b = room("b")
  expect(act(USER, "@matomezu/base:admin-set", { workroom: a }).ok).toBe(true)
  const project = act(USER, "@matomezu/taskboard:project-add", { name: "P" }).result?.project as string
  // プロジェクト情報のブックの、用語集のページの行（隠しページも。expect が書き換えないよう写す）
  const glossaries = () => {
    const yard = w.folders[backyardIdOf(PROJECT_INFO)] as { lineup: readonly { id: string }[] }
    return yard.lineup.flatMap(r =>
      (w.folders[r.id] as { lineup: readonly { id: string }[] }).lineup.flatMap(e => {
        const page = w.pages[e.id] as { type?: string; hidden?: boolean; terms?: unknown; banned?: unknown }
        return page.type === PROJECT_GLOSSARY.id ? [structuredClone({ ...page, id: e.id })] : []
      }),
    )
  }
  const page = () => glossaries()[0]?.id as string
  // 用語集のページの入っているブック
  const book = () => {
    const yard = w.folders[backyardIdOf(PROJECT_INFO)] as { lineup: readonly { id: string }[] }
    return yard.lineup.find(r =>
      (w.folders[r.id] as { lineup: readonly { id: string }[] }).lineup.some(e => e.id === page()),
    )?.id as string
  }
  // actions を 1 つのアクションバルクで行う（全部通るか、全部断られる）
  const bulk = (actor: Actor, actions: readonly { action: string; args: unknown; on?: { record?: string } }[]) => {
    const at = { newId: () => `n${++n}`, now: "2026-12-07T00:00:00.000Z", today: "2026-12-07" }
    const done = performBulk(w, actions.map(a => ({ ...a, ...at })) as never, {
      catalog: CORE_CATALOG,
      controlCenter: BUILTIN_CONTROL_CENTER as never,
      lang: "ja",
      actor,
    })
    if (done.ok)
      w = {
        ...w,
        pages: withRows(w.pages, done.changes?.pages as Record<string, unknown> | undefined),
        folders: withRows(w.folders, done.changes?.folders as Record<string, unknown> | undefined),
        ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
        counters: withCounters(w.counters, done.counters),
        settings: done.settings ?? w.settings,
      }
    return done as { ok: boolean; kind?: string; payloads?: Done["payloads"]; hostMessages?: Done["hostMessages"] }
  }
  const turn = (actor: Actor, state: "on" | "off") => act(actor, G("glossary-switch"), { project, state })
  // 画面の Off: 用語集を空にして隠す（同じアクションバルクで）
  const off = (actor: Actor = USER) =>
    bulk(actor, [
      { action: G("glossary-clear"), args: { project } },
      { action: G("glossary-switch"), args: { project, state: "off" } },
    ])
  const records = <T>(subject: string) => Object.values(w.records[subject] ?? {}) as T[]
  // 今の状態（行って書いた物を重ねたあと）
  const now = () => w
  return { act, a, b, project, glossaries, page, book, turn, off, bulk, records, now }
}
