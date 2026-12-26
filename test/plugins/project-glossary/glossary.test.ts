// プロジェクト用語集: プロジェクトを作るとプロジェクト情報のブックに隠しページ（Off）で 1 枚出来、2 枚目は出来ない。行と使わない言葉を書くのは利用者だけ。
// 見せる（glossary-switch の On）のは利用者と管理者のワークルームの AI、隠す（Off）のは利用者だけで、Off は同じアクションバルクで用語集を空にして（glossary-clear）から。隠れている間は書けない。分類ごとの並び
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { withBackyardPages } from "../../../web/src/plugins/base"
import { PROJECT_GLOSSARY, termGroupsOf } from "../../../web/src/plugins/project-glossary/glossary"
import { ONE_GLOSSARY } from "../../../web/src/plugins/project-glossary/permission"
import { ai, G, PROJECT_INFO, world } from "../../project-world"
import { CORE_CATALOG, NAMING } from "../../support"

test("プロジェクトを作ると、プロジェクト情報のブックに用語集のページが隠しページで 1 枚出来、プロジェクトを直しても 2 枚目は出来ない", () => {
  const x = world()
  expect(x.glossaries()).toEqual([expect.objectContaining({ type: PROJECT_GLOSSARY.id, hidden: true })])
  expect(x.act(USER, "@matomezu/taskboard:project-update", { name: "改名" }, { record: x.project }).ok).toBe(true)
  expect(x.turn(USER, "on").ok).toBe(true)
  expect(x.act(USER, "@matomezu/taskboard:project-update", { name: "再改名" }, { record: x.project }).ok).toBe(true)
  expect(x.glossaries()).toHaveLength(1)
  expect(x.glossaries()[0]).not.toHaveProperty("hidden")
})

test("用語集のページは書庫から作れず、1 冊のブックに 2 枚在る結果は認可ステップ one-glossary が断る", () => {
  const x = world()
  x.turn(USER, "on")
  expect(x.act(USER, "@matomezu/base:page-create", { type: PROJECT_GLOSSARY.id, title: "2 枚目" }).ok).toBe(false)
  const glossary = { kind: "page", id: x.page(), type: PROJECT_GLOSSARY.id }
  const folderOf = (pages: readonly object[]) => ({ id: "f", title: "F", folderRole: "book", lineup: pages })
  const keeps = (after: object) => ONE_GLOSSARY.keeps?.({ kind: "folder", after } as never)
  expect(keeps(folderOf([glossary]))).toBe(true)
  expect(keeps(folderOf([glossary, { ...glossary, id: "other" }]))).toBe(false)
})

test("On の用語集は、ページの複製でも書庫の複製（ページもブックも）でも 2 枚目が出来ない", () => {
  const x = world()
  x.turn(USER, "on")
  // ページの複製は、タイプが複製を名乗らないので断る（ページでも書庫でも）
  const notCopied = { ok: false, detail: expect.stringContaining("pages cannot be duplicated") }
  expect(x.act(USER, "@matomezu/base:page-duplicate", { page: x.page() }, { book: x.book() })).toMatchObject(notCopied)
  expect(x.act(USER, "@matomezu/base:entry-duplicate", { entry: x.page() })).toMatchObject(notCopied)
  // ブックの複製は、バックヤードのブックなので断る
  expect(x.act(USER, "@matomezu/base:entry-duplicate", { entry: x.book() })).toMatchObject({
    ok: false,
    detail: expect.stringContaining("is in a backyard"),
  })
  expect(x.glossaries()).toHaveLength(1)
})

test("行と使わない言葉を書けるのは利用者だけ（AI は管理者でも書けない）。base のページのフィールドでも書けない", () => {
  const x = world()
  x.turn(USER, "on")
  const on = { page: x.page() }
  const term = { term: "用語提案", meaning: "AI が用語集に言葉を足す頼み", category: "ブックの中身" }
  expect(x.act(ai(x.a), G("term-set"), term, on)).toMatchObject({ ok: false })
  expect(x.act(ai(x.a), G("banned-set"), { banned: [{ word: "口", instead: "フィールド" }] }, on)).toMatchObject({
    ok: false,
  })
  const added = x.act(USER, G("term-set"), term, on)
  expect(added.ok).toBe(true)
  const id = added.result?.id as string
  expect(x.act(USER, G("banned-set"), { banned: [{ word: "口", instead: "フィールド" }] }, on).ok).toBe(true)
  expect(x.glossaries()[0]).toMatchObject({
    terms: [{ id, ...term }],
    banned: [{ id: expect.any(String), word: "口", instead: "フィールド" }],
  })
  expect(x.act(USER, G("term-set"), { ...term, meaning: "別" }, on)).toMatchObject({ ok: false })
  expect(x.act(USER, G("term-set"), { id, ...term, meaning: "直した" }, on).ok).toBe(true)
  expect(x.act(ai(x.a), G("term-remove"), { id }, on)).toMatchObject({ ok: false })
  expect(x.act(USER, G("term-remove"), { id }, on).ok).toBe(true)
  expect(x.glossaries()[0]?.terms).toEqual([])
  expect(
    x.act(
      USER,
      "@matomezu/base:page-update",
      { fields: { terms: [{ id: "t", term: "x", meaning: "", category: "" }] } },
      on,
    ).ok,
  ).toBe(false)
})

test("見せるのは利用者と管理者のワークルームの AI だけ。ほかの AI はプロジェクト情報の認可ステップに止められる", () => {
  const x = world()
  expect(x.turn(ai(x.b), "on")).toMatchObject({ ok: false, permission: "@matomezu/taskboard:release-note-writers" })
  expect(x.glossaries()[0]?.hidden).toBe(true)
  expect(x.turn(ai(x.a), "on").ok).toBe(true)
  expect(x.glossaries()[0]).not.toHaveProperty("hidden")
  expect(x.turn(ai(x.b), "off")).toMatchObject({ ok: false, permission: "@matomezu/taskboard:release-note-writers" })
  expect(x.off().ok).toBe(true)
  expect(x.glossaries()[0]?.hidden).toBe(true)
  expect(x.act(USER, G("glossary-switch"), { project: "none", state: "on" })).toMatchObject({
    ok: false,
    reason: "no-page",
  })
})

test("Off は用語の行と使わない言葉を空にしてから隠し、隠れている間は利用者も行を書けない。On に戻すと空の用語集", () => {
  const x = world()
  x.turn(USER, "on")
  const on = { page: x.page() }
  expect(x.act(USER, G("term-set"), { term: "語", meaning: "", category: "" }, on).ok).toBe(true)
  expect(x.act(USER, G("banned-set"), { banned: [{ word: "否", instead: "" }] }, on).ok).toBe(true)
  // 行が残ったまま隠すのは断る（隠れた用語集はいつも空）
  expect(x.turn(USER, "off")).toMatchObject({ ok: false, detail: expect.stringContaining("glossary-clear") })
  expect(x.off().ok).toBe(true)
  expect(x.glossaries()[0]).toMatchObject({ hidden: true })
  expect(x.glossaries()[0]).not.toHaveProperty("terms")
  expect(x.glossaries()[0]).not.toHaveProperty("banned")
  expect(x.act(USER, G("term-set"), { term: "別", meaning: "", category: "" }, on)).toMatchObject({ ok: false })
  x.turn(USER, "on")
  expect(x.glossaries()[0]).not.toHaveProperty("terms")
})

test("Off にできるのは利用者だけ（管理者の AI も断る）。空の用語集も同じバルクで Off にでき、Off が断られたら空にした分も残らない", () => {
  const x = world()
  x.turn(USER, "on")
  expect(x.off(ai(x.a)).ok).toBe(false)
  expect(x.glossaries()[0]).not.toHaveProperty("hidden")
  expect(x.act(USER, G("term-set"), { term: "語", meaning: "", category: "" }, { page: x.page() }).ok).toBe(true)
  // 空にするのはできても、同じバルクの Off が断られれば、行も残る
  expect(
    x.bulk(USER, [
      { action: G("glossary-clear"), args: { project: x.project } },
      { action: G("glossary-switch"), args: { project: "none", state: "off" } },
    ]).ok,
  ).toBe(false)
  expect(x.glossaries()[0]?.terms).toEqual([expect.objectContaining({ term: "語" })])
  expect(x.off().ok).toBe(true)
  // 生まれてすぐの空の用語集を On にしてすぐ Off
  const y = world()
  y.turn(USER, "on")
  expect(y.off().ok).toBe(true)
  expect(y.glossaries()[0]?.hidden).toBe(true)
})

test("用語の行は分類ごとに並べ、分類は初めて出た順、分類の無い行は末尾、分類の中は足した順", () => {
  const row = (term: string, category: string) => ({ id: term, term, meaning: "", category })
  const groups = termGroupsOf([row("う", ""), row("す", "画面"), row("か", "中身"), row("あ", "画面"), row("い", "")])
  expect(groups.map(g => [g.category, g.terms.map(t => t.term)])).toEqual([
    ["画面", ["す", "あ"]],
    ["中身", ["か"]],
    ["", ["う", "い"]],
  ])
})

test("今あるプロジェクト情報のブックに欠けた用語集を足すと、名乗った順（プロジェクトの管理者ノートのすぐ後ろ）に入る", () => {
  const page = (id: string, type: string, extra: object = {}) => ({
    kind: "page" as const,
    id,
    type,
    title: id,
    paper: "@matomezu/base:a4",
    orientation: "portrait" as const,
    ...extra,
  })
  const book = {
    id: "b",
    title: "P",
    lineup: [
      page("note", "@matomezu/workroom-note:workroom-note", { which: "project-admin" }),
      page("notes", "@matomezu/taskboard:release-notes"),
    ],
  }
  let n = 0
  const next = withBackyardPages(book as never, PROJECT_INFO, {
    catalog: CORE_CATALOG,
    lang: "ja",
    naming: NAMING,
    newId: () => `g${++n}`,
  } as never)
  expect("lineup" in next && next.lineup.map(e => (e as { type?: string }).type)).toEqual([
    "@matomezu/workroom-note:workroom-note",
    PROJECT_GLOSSARY.id,
    "@matomezu/taskboard:release-notes",
  ])
})

test("使わない言葉は一覧をまとめて書く: id の在る物は残し、無い物は足し、書かない物は消す。同じ語が 2 つと、知らない id は断る", () => {
  const x = world()
  x.turn(USER, "on")
  const on = { page: x.page() }
  const set = (banned: object[]) => x.act(USER, G("banned-set"), { banned }, on)
  expect(
    set([
      { word: "口", instead: "" },
      { word: "核", instead: "中心" },
    ]).ok,
  ).toBe(true)
  const [mouth, core] = (x.glossaries()[0]?.banned ?? []) as { id: string }[]
  expect(
    set([
      { id: core!.id, word: "核", instead: "芯" },
      { word: "幹", instead: "" },
    ]).ok,
  ).toBe(true)
  expect(x.glossaries()[0]?.banned).toEqual([
    { id: core!.id, word: "核", instead: "芯" },
    { id: expect.any(String), word: "幹", instead: "" },
  ])
  expect(
    set([
      { word: "幹", instead: "" },
      { word: "幹", instead: "x" },
    ]),
  ).toMatchObject({ ok: false })
  expect(set([{ id: mouth!.id, word: "口", instead: "" }])).toMatchObject({ ok: false })
  expect(set([]).ok).toBe(true)
  expect(x.glossaries()[0]?.banned).toEqual([])
})

test("新しいプロジェクトの用語集のページの形は、今あるプロジェクトに Go の移し替え（migrate_project_glossaries.go）が足す形と同じ", () => {
  const x = world()
  // internal/storage/migrate_project_glossaries_test.go の want と同じ（名前は利用者の言語で付く）
  expect(x.glossaries() as unknown[]).toEqual([
    {
      kind: "page",
      id: expect.any(String),
      type: PROJECT_GLOSSARY.id,
      title: expect.any(String),
      paper: "@matomezu/base:a4",
      orientation: "portrait",
      hidden: true,
    },
  ])
})

test("分類を変えるのは確認した全行だけ。既存分類への統合、対象が変わった依頼、AI の書き込みは断る", () => {
  const x = world()
  x.turn(USER, "on")
  const on = { page: x.page() }
  const add = (term: string, category: string) =>
    x.act(USER, G("term-set"), { term, category, meaning: "意味" }, on).result?.id as string
  const ids = [add("甲", "画面"), add("乙", "画面")]
  add("丙", "別")
  const rename = G("category-rename")
  const args = { ids, category: "画面", name: "操作" }
  expect(x.act(ai(x.a), rename, args, on).ok).toBe(false)
  expect(x.act(USER, rename, { ...args, name: " 別 " }, on).ok).toBe(false)
  expect(x.act(USER, rename, { ...args, ids: ids.slice(1) }, on).ok).toBe(false)
  expect(x.act(USER, rename, args, on).ok).toBe(true)
  expect(x.glossaries()[0]).toMatchObject({
    terms: [{ id: ids[0], category: "操作" }, { id: ids[1], category: "操作" }, { category: "別" }],
  })
})

test("使わない言葉を開いたあとに別の窓が足した語は、古い一覧の保存で消せない", () => {
  const x = world()
  x.turn(USER, "on")
  const on = { page: x.page() }
  const banned = [{ word: "口", instead: "フィールド" }]
  expect(x.act(USER, G("banned-set"), { banned }, on).ok).toBe(true)
  expect(x.act(USER, G("banned-set"), { banned: [], expected: [] }, on).ok).toBe(false)
  expect(x.glossaries()[0]).toMatchObject({ banned })
})
