// シーケンス図のアクション（plugins/page-types/sequence/actions.ts・page-fields.ts）: 作る・足す・書き換える・消す・断り、ページの複製で from・to も新しい id に付け替わる
import { expect, test } from "bun:test"
import { z } from "zod"
import { picturePaint } from "../../../../web/src/plugins/page-types/sequence/paint"
import {
  LOST_SIDE,
  pictureProps,
  pictureShapes,
  pictureSize,
} from "../../../../web/src/plugins/page-types/sequence/picture"
import { flatSteps, isArrow, type Sequence, sequenceOf } from "../../../../web/src/plugins/page-types/sequence/steps"
import { CORE_CATALOG, newStore } from "../../../support"

const SEQUENCE = "@matomezu/sequence:sequence"
type Store = ReturnType<typeof newStore>

const pages = (store: Store) => {
  const book = store.state.getState().books.b1 as unknown as { lineup: { id: string; type?: string }[] }
  return book.lineup.filter(p => p.type === SEQUENCE)
}
const dataOf = (store: Store, id: string): Sequence => sequenceOf(pages(store).find(p => p.id === id) as never)!

const add = (store: Store, fields: object, rest: object = {}) =>
  store.actions.perform("@matomezu/base:page-add", { type: SEQUENCE, fields, ...rest } as never, { book: "b1" }) as {
    ok: boolean
    message?: string
  }

const LIFELINES = [
  { key: "u", caption: "利用者" },
  { key: "s", caption: "サーバー" },
]
const STEPS = [
  { kind: "call", from: "u", to: "s", caption: "頼む" },
  {
    kind: "alt",
    sections: [
      { caption: "合う", steps: [{ kind: "reply", from: "s", to: "u", caption: "返す" }] },
      { caption: "合わない", steps: [] },
    ],
  },
]

// シーケンス図のページを 1 枚持つ store と、そのページで行う act
function made(rest: object = {}, steps: object[] = STEPS) {
  const store = newStore()
  expect(add(store, { lifelines: LIFELINES, steps }, rest)).toMatchObject({ ok: true })
  const id = pages(store)[0]!.id
  return {
    store,
    id,
    data: () => dataOf(store, id),
    act: (name: string, args: object) =>
      store.actions.perform(`@matomezu/sequence:${name}` as never, args as never, { page: id } as never) as {
        ok: boolean
        message?: string
      },
  }
}

const refusal = (done: { ok: boolean }) => {
  expect(done.ok).toBe(false)
  return JSON.stringify(done)
}

test("作るときの key は id に替わり、from・to はその id を指す。key の重なりと、無い key は断る", () => {
  const { data } = made()
  const [u, s] = data().lifelines
  expect(flatSteps(data().steps).filter(isArrow)).toMatchObject([
    { from: u!.id, to: s!.id },
    { from: s!.id, to: u!.id },
  ])
  expect(JSON.stringify(data())).not.toContain('"key"')
  const store = newStore()
  expect(refusal(add(store, { lifelines: [LIFELINES[0], LIFELINES[0]] }))).toContain("written twice")
  expect(refusal(add(store, { lifelines: LIFELINES, steps: [{ kind: "call", from: "u", to: "x" }] }))).toContain(
    "x is not a key",
  )
  expect(pages(store)).toEqual([])
})

test("足す: 区切りの中へ入れられる。分岐そのもの・無いライフライン・終わりより後ろは断り、何も変えない", () => {
  const { data, act } = made()
  const [u, s] = data().lifelines.map(l => l.id)
  const alt = data().steps[1] as { id: string; sections: { id: string; steps: unknown[] }[] }
  const steps = [{ kind: "call", from: u, to: s, caption: "もう一度" }]
  expect(act("step-add", { into: alt.sections[1]!.id, steps })).toMatchObject({ ok: true })
  expect((data().steps[1] as typeof alt).sections[1]!.steps).toHaveLength(1)
  const before = data()
  expect(refusal(act("step-add", { into: alt.id, steps }))).toContain("one of its sections")
  expect(refusal(act("step-add", { steps: [{ kind: "call", from: u, to: "zz" }] }))).toContain("no lifeline zz")
  expect(refusal(act("step-add", { index: 9, steps }))).toContain("past the end")
  expect(data()).toEqual(before)
})

test("書き換える: 呼び出しと返事を入れ替え、種類に合わない項目は断る", () => {
  const { data, act } = made()
  const first = data().steps[0]!.id
  expect(act("step-update", { step: first, kind: "reply", caption: "済み" })).toMatchObject({ ok: true })
  expect(data().steps[0]).toMatchObject({ kind: "reply", caption: "済み" })
  expect(refusal(act("step-update", { step: first, kind: "loop" }))).toContain("not for a step of kind reply")
  const section = (data().steps[1] as { sections: { id: string }[] }).sections[0]!.id
  expect(refusal(act("step-update", { step: section, from: "x" }))).toContain("only a caption")
})

test("区切りは 2 つより減らせない。ライフラインを消すと、その矢印も消え、消した物を返す", () => {
  const { data, act } = made()
  const section = (data().steps[1] as { sections: { id: string }[] }).sections[0]!.id
  expect(refusal(act("step-remove", { steps: [section] }))).toContain("at least 2 sections")
  const arrows = flatSteps(data().steps)
    .filter(isArrow)
    .map(s => s.id)
  const done = act("lifeline-remove", { lifeline: data().lifelines[1]!.id })
  expect(done).toMatchObject({ ok: true, result: { removed: arrows } })
  expect(data().lifelines).toHaveLength(1)
  expect(flatSteps(data().steps).filter(isArrow)).toEqual([])
})

test("区切りを番目へ足す。絵と色は null で消える。区切りを動かす・外すのは、わけを伝えて断る", () => {
  const { data, act } = made()
  const alt = () => data().steps[1] as { id: string; sections: { id: string; caption: string }[] }
  expect(act("section-add", { alt: alt().id, index: 1, caption: "間" })).toMatchObject({ ok: true })
  expect(alt().sections.map(s => s.caption)).toEqual(["合う", "間", "合わない"])
  expect(refusal(act("section-add", { alt: alt().id, index: 9 }))).toContain("past the end")
  const section = alt().sections[0]!.id
  expect(refusal(act("step-move", { step: section }))).toContain("is a section of an alt")
  expect(refusal(act("step-unwrap", { step: section }))).toContain("is a section of an alt")
  const lifeline = data().lifelines[0]!.id
  act("lifeline-update", { lifeline, icon: "@matomezu/sequence:lifeline-icon-person", color: "primary" })
  expect(data().lifelines[0]).toMatchObject({ icon: "@matomezu/sequence:lifeline-icon-person", color: "primary" })
  act("lifeline-update", { lifeline, icon: null, color: null })
  expect(data().lifelines[0]).toEqual({ id: lifeline, caption: "利用者" })
})

test("固定の紙に入らなくなる変更は断る。可変ページなら、改ページして入る", () => {
  const many = (u: string, s: string) =>
    Array.from({ length: 60 }, (_, i) => ({ kind: "call", from: u, to: s, caption: `${i}` }))
  const fixed = made({ grows: false })
  const [u, s] = fixed.data().lifelines.map(l => l.id)
  expect(refusal(fixed.act("step-add", { steps: many(u!, s!) }))).toContain("height of the paper")
  const growing = made({ grows: true })
  const [v, w] = growing.data().lifelines.map(l => l.id)
  expect(growing.act("step-add", { steps: many(v!, w!) })).toMatchObject({ ok: true })
})

test("ページを複製すると、中の id が振り直され、from・to も写しのライフラインを指す", () => {
  const { store, id, data } = made()
  expect(store.actions.perform("@matomezu/base:page-duplicate", { page: id }, { book: "b1" }).ok).toBe(true)
  const copy = dataOf(store, pages(store).find(p => p.id !== id)!.id)
  const own = new Set(copy.lifelines.map(l => l.id))
  for (const l of data().lifelines) expect(own.has(l.id)).toBe(false)
  const arrows = flatSteps(copy.steps).filter(isArrow)
  expect(arrows).toHaveLength(2)
  for (const a of arrows) expect([own.has(a.from), own.has(a.to)]).toEqual([true, true])
})

test("ライフラインは、シェイプの絵かサービスアイコンの下に名前を描く形にでき、null で箱に戻る。色と箱の絵は残る。無い絵は断る", () => {
  const { act, data } = made()
  const [u] = data().lifelines
  const icon = "@matomezu/sequence:lifeline-icon-person"
  const person = { shape: "@matomezu/art:shape-person" }
  const change = (args: object) => act("lifeline-update", { lifeline: u!.id, ...args })
  expect(change({ icon, color: "#336699" })).toMatchObject({ ok: true })
  expect(change({ picture: person })).toMatchObject({ ok: true })
  expect(data().lifelines[0]).toMatchObject({ icon, color: "#336699", picture: person })
  expect(change({ caption: "客" })).toMatchObject({ ok: true })
  expect(data().lifelines[0]?.picture).toEqual(person)
  const service = { serviceIcon: "@matomezu/aws-icons:lambda" }
  expect(change({ picture: service })).toMatchObject({ ok: true })
  expect(data().lifelines[0]?.picture).toEqual(service)
  for (const picture of [
    { shape: "@matomezu/art:shape-none" },
    { shape: "@matomezu/box:shape-box" },
    { shape: "@matomezu/service-icon:shape-service-icon" }, // 絵を選ばないと置けないシェイプ
    { serviceIcon: "@matomezu/aws-icons:none" },
  ])
    refusal(change({ picture }))
  refusal(act("lifeline-add", { caption: "x", picture: { shape: "none" } }))
  expect(change({ picture: null })).toMatchObject({ ok: true })
  expect(data().lifelines[0]).toEqual({ id: u!.id, caption: "客", icon, color: "#336699" })
})

test("作るときも絵を選べる。無い絵は断る", () => {
  const store = newStore()
  const drawn = (picture: object) => add(store, { lifelines: [{ key: "u", caption: "u", picture }] })
  refusal(drawn({ shape: "none" }))
  refusal(drawn({ serviceIcon: "none" }))
  expect(drawn({ shape: "@matomezu/art:shape-db" })).toMatchObject({ ok: true })
  expect(dataOf(store, pages(store)[0]!.id).lifelines[0]?.picture).toEqual({ shape: "@matomezu/art:shape-db" })
})

test("シェイプの絵は、項目の形を通して描く（既定の値が入り、色の項目が無ければ色なし）。機能台帳に無い絵は、枠の大きさ", () => {
  const def = (props: z.ZodType) => ({
    kind: "shape",
    capabilities: ["@matomezu/base:art", "@matomezu/base:on-slide"],
    props,
    size: { w: 9, h: 9 },
  })
  const catalog = {
    items: new Map([
      ["x:plain", def(z.strictObject({ caption: z.string(), look: z.string().default("soft") }))],
      ["x:colored", def(z.strictObject({ caption: z.string(), color: z.string().optional() }))],
      ["x:needy", def(z.strictObject({ caption: z.string(), icon: z.string() }))],
    ]),
  } as unknown as Parameters<typeof pictureProps>[0]
  expect(pictureProps(catalog, "x:plain", "#123456")).toEqual({ caption: "", look: "soft" })
  expect(pictureProps(catalog, "x:colored", "#123456")).toEqual({ caption: "", color: "#123456" })
  expect(pictureProps(catalog, "x:needy")).toBeUndefined()
  expect(pictureSize(catalog, { shape: "x:plain" })).toEqual({ w: 9, h: 9 })
  expect(pictureSize(catalog, { shape: "x:gone" })).toEqual({ w: LOST_SIDE, h: LOST_SIDE })
})

test("人のシェイプも絵に選べ、AI に見せる色は、絵が自分で決める服と線の色（色を付ければ服だけ）。鳥は、選ばないと置けないので出ない", () => {
  const ids = pictureShapes(CORE_CATALOG).map((d): string => d.id)
  expect(ids).toContain("@matomezu/art:shape-human")
  expect(ids).not.toContain("@matomezu/bird:shape-bird")
  const paint = (color?: string) => picturePaint(CORE_CATALOG, "@matomezu/art:shape-human", color)
  expect(paint()).toMatchObject({ "--art-fill": "#428afa", "--art-line": "#162e4a" })
  expect(paint("#336699")).toMatchObject({ "--art-fill": "#336699", "--art-line": "#162e4a" })
})
