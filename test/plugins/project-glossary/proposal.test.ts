// 用語提案: ワークルームの AI がまとめて出し、利用者が 1 語ずつ決め、全部決まった時に 1 回だけ出した AI に知らせて消える。取り下げ・行える者・Off・郵便とその様子・プロジェクトを消したとき・作業の行
import { expect, test } from "bun:test"
import { AI_NOT_JOINED, USER } from "../../../web/src/core/actor"
import { TERM_PROPOSAL, type TermProposal, wordOf } from "../../../web/src/plugins/project-glossary/proposal"
import { HITS_MAX } from "../../../web/src/plugins/project-glossary/proposal-actions"
import { termProposalMailOf, termProposalMailState } from "../../../web/src/plugins/project-glossary/proposal-mail"
import { ai, G, world } from "../../project-world"
import { CORE_CATALOG } from "../../support"

const MAIL = "@matomezu/base:mail"
const ADD = { change: "add", term: "用語提案", meaning: "AI の頼み", category: "中身", reason: "名前に使う" }
const BAN = { change: "ban", word: "ドロワー", instead: "パネル", reason: "紛れる" }

// On の用語集に「書庫」「紙」の行が在り、b が使う
function on() {
  const x = world()
  x.turn(USER, "on")
  for (const term of ["書庫", "紙"])
    x.act(USER, G("term-set"), { term, meaning: "元の意味", category: "画面" }, { page: x.page() })
  const propose = (items: readonly object[], room = x.b) =>
    x.act(ai(room), G("term-propose"), { project: x.project, items })
  const proposals = () => x.records<TermProposal>(TERM_PROPOSAL.id)
  const adopt = (proposal: string, item: string, as?: object) =>
    x.act(USER, G("term-adopt"), { proposal, item, ...(as ? { as } : {}) })
  const decline = (proposal: string, item: string, reason = "") =>
    x.act(USER, G("term-decline"), { item, reason }, { record: proposal })
  const withdraw = (room: string, proposal: string, items?: readonly string[]) =>
    x.act(ai(room), G("term-withdraw"), items ? { items } : {}, { record: proposal })
  const terms = () =>
    (x.glossaries()[0]?.terms ?? []) as { id: string; term: string; meaning: string; category: string }[]
  const rows = () => terms().map(t => `${t.term}/${t.meaning}/${t.category}`)
  return { ...x, propose, proposals, adopt, decline, withdraw, terms, rows }
}
type X = ReturnType<typeof on>

test("混ぜて出した語を 1 語ずつ決め、全部決まった時に 1 回だけ、採用・修正した値・断った理由を出した AI に知らせて消える", () => {
  const x = on()
  const items = [
    ADD,
    { change: "edit", now: "書庫", meaning: "新しい意味", reason: "r" },
    { change: "remove", now: "紙", reason: "r" },
    BAN,
    { ...ADD, term: "郵便", meaning: "m" },
  ]
  const made = x.propose(items)
  expect(made).toMatchObject({
    ok: true,
    result: { items: [{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4" }, { id: "5" }] },
  })
  const id = x.proposals()[0]!.id
  for (const done of [
    x.adopt(id, "1", { term: "用語の提案", meaning: "直した", category: "新分類" }),
    x.adopt(id, "2"),
    x.adopt(id, "3"),
    x.adopt(id, "4"),
  ]) {
    expect(done.ok).toBe(true)
    expect(done.payloads ?? []).toEqual([])
  }
  expect(x.proposals()).toHaveLength(1)
  const last = x.decline(id, "5", "レターで足りる")
  expect(last).toMatchObject({ ok: true, payloads: [{ to: { workroom: "b" }, noRecipient: "skip" }] })
  expect(last.payloads).toHaveLength(1)
  for (const said of [
    '"用語提案": adopted as the user changed it',
    "用語の提案",
    '"書庫": adopted\n',
    'declined: "レターで足りる"',
  ])
    expect(last.payloads?.[0]?.text).toContain(said)
  expect(x.proposals()).toEqual([])
  expect(x.rows()).toEqual(["書庫/新しい意味/画面", "用語の提案/直した/新分類"])
  expect(x.glossaries()[0]?.banned).toMatchObject([{ word: "ドロワー", instead: "パネル" }])
})

test("採用は、今の用語集に同じ語が在るか、直す行がもう無ければ断り、提案は残る。断った語は使わない言葉に入らない", () => {
  const x = on()
  x.propose([{ ...ADD, term: "本棚" }, { change: "edit", now: "紙", meaning: "m", reason: "r" }, BAN])
  const id = x.proposals()[0]!.id
  x.act(USER, G("term-set"), { term: "本棚", meaning: "", category: "" }, { page: x.page() })
  x.act(USER, G("term-remove"), { id: x.terms()[1]!.id }, { page: x.page() })
  x.act(USER, G("banned-set"), { banned: [{ word: "ドロワー", instead: "" }] }, { page: x.page() })
  for (const item of ["1", "2", "3"]) expect(x.adopt(id, item)).toMatchObject({ ok: false, reason: "refused" })
  expect(x.adopt(id, "1", { term: "書庫室", meaning: "m", category: "" }).ok).toBe(true)
  for (const item of ["2", "3"]) expect(x.decline(id, item).ok).toBe(true)
  expect(x.glossaries()[0]?.banned).toHaveLength(1)
  expect(x.adopt(id, "1").ok).toBe(false)
})

test("直す提案は、出した後に利用者が直した所を、提案の変えない値では上書きしない", () => {
  const x = on()
  x.propose([{ change: "edit", now: "書庫", meaning: "新しい意味", reason: "r" }])
  const row = x.terms()[0]!.id
  x.act(USER, G("term-set"), { id: row, term: "大書庫", meaning: "元の意味", category: "別" }, { page: x.page() })
  expect(x.adopt(x.proposals()[0]!.id, "1").ok).toBe(true)
  expect(x.rows()[0]).toBe("大書庫/新しい意味/別")
})

test("取り下げは出したワークルームの AI だけで、決まっていない語だけ。残りが全部決まっていれば、その結果を返して消える", () => {
  const x = on()
  x.propose([ADD, BAN, { ...ADD, term: "郵便" }])
  const id = x.proposals()[0]!.id
  x.adopt(id, "1")
  expect(x.withdraw(x.a, id).ok).toBe(false)
  expect(x.withdraw(x.b, id, ["1"]).ok).toBe(false)
  expect(x.withdraw(x.b, id, ["2"]).ok).toBe(true)
  expect(x.proposals()[0]?.items.map(wordOf)).toEqual(["用語提案", "郵便"])
  expect(x.withdraw(x.b, id)).toMatchObject({ ok: true, result: { results: '- add "用語提案": adopted' } })
  expect(x.proposals()).toEqual([])
})

test("出せるのはワークルームの AI だけ。採用と断るは AI に行えず、Off・無い用語・1 回の中の重なり・変わらない直しは断る", () => {
  const x = on()
  expect(x.act(USER, G("term-propose"), { project: x.project, items: [ADD] }).ok).toBe(false)
  expect(x.act(AI_NOT_JOINED, G("term-propose"), { project: x.project, items: [ADD] }).ok).toBe(false)
  for (const items of [
    [{ change: "remove", now: "無い", reason: "r" }],
    [ADD, { ...ADD, term: "用語 提案" }],
    [{ change: "edit", now: "紙", meaning: "元の意味", reason: "r" }],
  ])
    expect(x.propose(items)).toMatchObject({ ok: false, reason: "refused" })
  x.propose([ADD])
  const id = x.proposals()[0]!.id
  expect(x.act(ai(x.a), G("term-adopt"), { proposal: id, item: "1" }).ok).toBe(false)
  expect(x.act(ai(x.a), G("term-decline"), { item: "1", reason: "" }, { record: id }).ok).toBe(false)
  x.off()
  expect(x.propose([ADD])).toMatchObject({
    ok: false,
    detail: expect.stringContaining("does not use a project glossary"),
  })
})

test("全く同じ用語の「足す」と、一覧に在る使わない言葉は断り、書き方の違いだけなら字面の当たりで答える", () => {
  const x = on()
  x.act(USER, G("banned-set"), { banned: [{ word: "ドロワー", instead: "" }] }, { page: x.page() })
  expect(x.propose([{ ...ADD, term: "書庫" }])).toMatchObject({
    ok: false,
    detail: expect.stringContaining("propose edit with now 書庫"),
  })
  expect(x.propose([BAN])).toMatchObject({
    ok: false,
    detail: expect.stringContaining("already in the words not to use"),
  })
  expect(
    x.propose([
      { ...ADD, term: "書 庫" },
      { ...BAN, word: "ﾄﾞﾛﾜｰ" },
    ]),
  ).toMatchObject({
    ok: true,
    result: {
      items: [{ hits: [{ in: "term", how: "same" }] }, { hits: [{ in: "banned", how: "same" }] }],
    },
  })
})

test("字面の当たりは、用語集とほかの回の確認待ちの語から出し、上限までと残りの数を結果で返す。レコードには持たない", () => {
  const x = on()
  x.propose([{ ...ADD, term: "書庫室" }], x.a)
  const made = x.propose([
    { ...ADD, term: "書 庫" },
    { ...ADD, term: "書庫番" },
  ])
  const hits = [
    { in: "term", how: "same", word: "書庫", note: "元の意味", category: "画面" },
    { in: "proposed", how: "within", word: "書庫室", note: "", from: "a" },
  ]
  expect(made.result?.items).toEqual([
    { id: "1", hits, more: 0 },
    { id: "2", hits: [{ ...hits[0], how: "contains" }], more: 0 },
  ])
  expect(x.proposals().flatMap(p => p.items.filter(i => "hits" in i))).toEqual([])
  x.propose(Array.from({ length: HITS_MAX + 1 }, (_, i) => ({ ...ADD, term: `手紙${i}` })))
  const many = x.propose([{ ...ADD, term: "手紙" }]).result?.items as { hits: unknown[]; more: number }[]
  expect(many.map(i => [i.hits.length, i.more])).toEqual([[HITS_MAX, 1]])
})

test("Off にすると残る提案が同じ書き込みで消え、出した AI に決まった分も添えて知らせる。もう Off なら知らせない", () => {
  const x = on()
  x.propose([ADD, BAN])
  x.adopt(x.proposals()[0]!.id, "1")
  const off = x.off()
  expect(x.proposals()).toEqual([])
  expect(off.payloads).toMatchObject([{ to: { workroom: "b" }, noRecipient: "skip" }])
  expect(off.payloads?.[0]?.text).toContain('"用語提案": adopted\n- ban "ドロワー": removed without being decided')
  expect(x.off().payloads ?? []).toEqual([])
})

test("On・Off の切り替えは、そのプロジェクトのチケットで作業中のワークルームの AI だけに知らせる", () => {
  const x = on()
  const ticket = { project: x.project, name: "t", lane: "作業中", assignees: ["b"] }
  expect(x.act(USER, "@matomezu/taskboard:ticket-add", ticket)).toMatchObject({ ok: true })
  expect(x.off().payloads).toMatchObject([{ to: { workroom: "b" }, text: expect.stringContaining("turned off") }])
  expect(x.turn(USER, "on").payloads).toMatchObject([
    { to: { workroom: "b" }, text: expect.stringContaining("@matomezu/project-glossary:term-propose") },
  ])
})

test("用語提案郵便は、出すたびに 1 通届き、行き先は持たずにプロジェクトと提案と未開封の様子を持つ", () => {
  const x = on()
  const mails = () => x.records<{ mail: string; to?: object; props: { proposal: string } }>(MAIL)
  x.propose([ADD, BAN])
  expect(mails()).toMatchObject([
    {
      mail: G("term-proposal-mail"),
      from: "b",
      props: { project: x.project, proposal: x.proposals()[0]?.id, state: "not-opened", count: 2 },
    },
  ])
  expect(mails()[0]?.to).toBeUndefined()
  x.propose([{ ...ADD, term: "郵便" }], x.a)
  expect(mails()).toMatchObject([{}, { from: "a", props: { proposal: x.proposals()[1]?.id, count: 1 } }])
})

// 用語提案郵便の様子: 提案を消す書き込みで、決まった（決まった語が在る）か取り下げ（どの語も決めずに取り下げた）になる。
// 郵便が無ければ何も書かない。仕組みが提案を消した（Off）なら、郵便は未開封のまま、印は提案が消えた
test.each([
  ["採用で全部決まる", "decided", (x: X, id: string) => [x.adopt(id, "1"), x.adopt(id, "2")]],
  ["全部採用", "decided", (x: X, id: string) => [x.act(USER, G("term-adopt-all"), { proposal: id })]],
  ["断るで全部決まる", "decided", (x: X, id: string) => [x.adopt(id, "1"), x.decline(id, "2")]],
  ["どの語も決めずに取り下げ", "withdrawn", (x: X, id: string) => [x.withdraw(x.b, id)]],
  ["決まった語を残して取り下げ", "decided", (x: X, id: string) => [x.decline(id, "1"), x.withdraw(x.b, id)]],
  ["用語集を Off にした", "not-opened", (x: X) => [x.off()]],
] as const)("用語提案郵便の様子: %s → %s", (_, state, end) => {
  const x = on()
  x.propose([ADD, BAN])
  const id = x.proposals()[0]!.id
  for (const done of end(x, id)) expect(done.ok).toBe(true)
  expect(x.proposals()).toEqual([])
  expect(x.records<{ props: object }>(MAIL)[0]?.props).toMatchObject({ proposal: id, state })
  const p = termProposalMailOf(x.records<{ props: object }>(MAIL)[0]?.props)!
  expect(termProposalMailState(p, false)).toBe(state === "not-opened" ? "gone" : state)
})

test("郵便を消したあとに提案が決まっても、何も書かずに決まる", () => {
  const x = on()
  x.propose([ADD])
  const mail = x.records<{ id: string }>(MAIL)[0]!.id
  expect(x.act(USER, "@matomezu/base:mail-remove", {}, { record: mail }).ok).toBe(true)
  expect(x.adopt(x.proposals()[0]!.id, "1").ok).toBe(true)
  expect(x.records(MAIL)).toEqual([])
})

test("用語提案を開いたら、そのプロジェクトの未開封の郵便だけが回答中になる。利用者だけが行える", () => {
  const x = on()
  x.propose([ADD])
  x.propose([BAN])
  const id = x.proposals()[1]!.id
  x.decline(id, "1")
  const opened = (actor: Parameters<typeof x.act>[0]) =>
    x.act(actor, G("term-proposals-opened"), { project: x.project })
  expect(opened(ai(x.b)).ok).toBe(false)
  expect(opened(USER).ok).toBe(true)
  expect(x.records<{ props: { state: string } }>(MAIL).map(m => m.props.state)).toEqual(["answering", "decided"])
  x.propose([{ ...ADD, term: "郵便" }])
  expect(opened(USER).ok).toBe(true)
  expect(x.records<{ props: { state: string } }>(MAIL).map(m => m.props.state)).toEqual([
    "answering",
    "decided",
    "answering",
  ])
})

test("全部採用は、確認待ちの語だけをまとめて書き、1 回だけ知らせて消える。1 語でも書けなければ、その語を言って全部止める。AI は行えない", () => {
  const x = on()
  x.propose([ADD, { ...ADD, term: "本棚" }, { change: "remove", now: "紙", reason: "r" }, BAN])
  const { id } = x.proposals()[0]!
  const all = (actor: Parameters<typeof x.act>[0]) => x.act(actor, G("term-adopt-all"), { proposal: id })
  expect(all(ai(x.b)).ok).toBe(false)
  x.act(USER, G("term-set"), { term: "本棚", meaning: "", category: "" }, { page: x.page() })
  const before = x.rows()
  expect(JSON.stringify(all(USER))).toContain("本棚: the glossary already has the term")
  expect(x.rows()).toEqual(before)
  expect(x.decline(id, "2", "もう在る").ok).toBe(true)
  const done = all(USER)
  expect(done.payloads).toHaveLength(1)
  expect(done.payloads).toMatchObject([
    {
      to: { workroom: "b" },
      text: expect.stringMatching(/"用語提案": adopted\n.*"本棚": declined: "もう在る"\n.*"紙": adopted/),
    },
  ])
  expect(x.terms().map(t => t.term)).toEqual(["書庫", "本棚", "用語提案"])
  expect(x.glossaries()[0]?.banned).toMatchObject([{ word: "ドロワー", instead: "パネル" }])
  expect(x.proposals()).toEqual([])
  expect(all(USER).ok).toBe(false)
})

test("最後の語を採用で決めても、1 回だけ知らせて消える", () => {
  const x = on()
  x.propose([ADD])
  const done = x.adopt(x.proposals()[0]!.id, "1")
  expect(done.payloads).toMatchObject([{ to: { workroom: "b" }, text: expect.stringContaining('"用語提案": adopted') }])
  expect(x.proposals()).toEqual([])
})

test("出したワークルームが無くなっていても決められる。提案はプロジェクト情報のブックに結び付き、ブックが消えると core が消す", () => {
  const x = on()
  x.propose([ADD, BAN, { ...ADD, term: "郵便" }])
  expect(x.act(USER, "@matomezu/base:workroom-remove", {}, { record: x.b }).ok).toBe(true)
  const id = x.proposals()[0]!.id
  for (const done of [x.adopt(id, "1"), x.decline(id, "2"), x.adopt(id, "3")]) {
    expect(done).toMatchObject({ ok: true })
    expect(done.payloads ?? []).toEqual([])
  }
  expect(x.proposals()).toEqual([])
  x.propose([{ ...ADD, term: "手紙" }], x.a)
  expect(TERM_PROPOSAL.boundEntry).toBe("book")
  expect(x.proposals()[0]?.book).toBe(x.book())
})

test("作業の行は、見える用語集の在るプロジェクトのチケットの作業にだけ答える（プロジェクトはチケットの定義の project-of が答える）", () => {
  const x = world()
  const added = x.act(USER, "@matomezu/taskboard:ticket-add", { project: x.project, name: "t", lane: "作業中" })
  const ticket = (added.result as { ticket: string }).ticket
  const record = x.now().records["@matomezu/taskboard:ticket"]?.[ticket]
  const read = { record: () => record, find: () => [] }
  const work = { subject: "@matomezu/taskboard:ticket", id: ticket }
  const line = (type: string, key = work) =>
    TERM_PROPOSAL.aiWorkLine?.(
      key,
      read,
      { pagesIn: (_, k) => (k.id === x.project ? [{ id: "g", type } as never] : []) },
      CORE_CATALOG,
    )
  expect(line(G("project-glossary"))).toContain("@matomezu/project-glossary:term-propose")
  expect(line("@matomezu/taskboard:release-notes")).toBeUndefined()
  expect(line(G("project-glossary"), { subject: "other:work", id: "t1" })).toBeUndefined()
})

test("直す提案は、直す行が消えていれば、用語が無いと断る", () => {
  const x = on()
  x.propose([{ change: "edit", now: "書庫", meaning: "新しい意味", reason: "r" }])
  x.act(USER, G("term-remove"), { id: x.terms()[0]!.id }, { page: x.page() })
  expect(JSON.stringify(x.adopt(x.proposals()[0]!.id, "1"))).toContain("there is no term")
})
