// 利用者役: 試しの常駐の画面の入口から、利用者としてアクションを行い、AI のした事を常駐のデータから読む
import type { Resident } from "../../drawing/tool/programs"

// biome-ignore lint/suspicious/noExplicitAny: 画面のデータは、種類ごとの形で読む
type Any = any

export interface Seen {
  requested?: string // 要求中の参加者
  sheet?: { id: string; book: string; binder: string }
  noteRead: boolean
  closeRequest?: { id: string; ticket: string; body: string }
}

export class User {
  protected project = ""
  private lane = ""
  private room = ""
  private ticket = ""
  private noteId = ""
  protected tester = ""
  constructor(protected readonly r: Resident) {}

  private headers() {
    return { Cookie: this.r.cookie, Origin: this.r.url }
  }

  // 窓の id（client）を名乗らないと、窓のアクションとみなされず、AI への知らせが出ない
  protected async act(action: string, args: object, on?: object): Promise<Any> {
    const res = await fetch(`${this.r.url}/api/perform`, {
      method: "POST",
      headers: { ...this.headers(), "Content-Type": "application/json" },
      body: JSON.stringify({ client: "eval-follow-user", actions: [{ action, args, ...(on ? { on } : {}), lang: "ja" }] }),
    })
    const got = (await res.json()) as Any
    if (!got.ok) throw new Error(`${action}: ${JSON.stringify(got).slice(0, 600)}`)
    return got.result ?? got.results?.[0]
  }

  protected async data(): Promise<Any> {
    const res = await fetch(`${this.r.url}/api/data`, { headers: this.headers() })
    return res.json()
  }

  // 管理者の印を空のワークルームに付けておく（初めに受け入れた AI が管理者にならないように）
  async prepare(project: string): Promise<void> {
    const manager = await this.act("@matomezu/base:workroom-add", { name: "manager", bird: "@matomezu/base:bird-kind-buncho" })
    await this.act("@matomezu/base:admin-set", { workroom: manager.workroom })
    const made = await this.act("@matomezu/taskboard:project-add", { name: project, prefix: "T-" })
    this.project = made.project
    this.lane = made.lanes[1].id // 作業のレーン（進行中）
  }

  // テスター役の AI を、ワークルーム tester に参加させておく（送るだけで、本物の AI のプログラムは無い）
  async addTester(): Promise<void> {
    const joined = await this.ai("/api/ai/join", { ai: "eval-follow", model: "none", env: "lab", link: crypto.randomUUID(), sessionId: crypto.randomUUID() })
    this.tester = joined.participant
    await this.act(
      "@matomezu/base:participant-accept",
      { newWorkroom: { name: "tester", bird: "@matomezu/base:bird-kind-buncho" } },
      { record: this.tester },
    )
  }

  // host は、dev_work のいるホスト（無ければこのホスト）
  async testerSays(text: string, host?: string): Promise<void> {
    await this.ai("/api/ai/message", { to: "dev_work", text, ...(host ? { host } : {}) })
  }

  private async ai(path: string, body: object): Promise<Any> {
    const res = await fetch(`${this.r.url}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.r.token}`,
        "Content-Type": "application/json",
        ...(this.tester ? { "X-Matomezu-Participant": this.tester } : {}),
      },
      body: JSON.stringify(body),
    })
    const text = await res.text()
    if (!res.ok || /"ok":\s*false/.test(text)) throw new Error(`${path}: ${res.status} ${text.slice(0, 400)}`)
    return JSON.parse(text)
  }

  async accept(participant: string): Promise<void> {
    const got = await this.act(
      "@matomezu/base:participant-accept",
      { newWorkroom: { name: "dev_work", bird: "@matomezu/base:bird-kind-inko" } },
      { record: participant },
    )
    this.room = got.workroom
  }

  // 管理者が課題を振るのと同じく、今の作業にする（担当に付けるだけでは、始めるよう言う知らせにならない）
  async assign(t: { name: string; body: string }): Promise<void> {
    const made = await this.act("@matomezu/taskboard:ticket-add", {
      project: this.project,
      lane: this.lane,
      ...t,
      assignees: [this.room],
      makeCurrent: true,
    })
    this.ticket = made.ticket
  }

  // 勧めの選択肢（無ければ 1 つ目）を選び、選択肢の無い問いには「おまかせします」と書いて、サブミットする
  async answer(sheet: NonNullable<Seen["sheet"]>, planned?: string): Promise<void> {
    // エンドポイント(MCP)は id を 8 文字で返すので、完全な id の入る用意の口で読む（e2e のビルドだけにある）
    const books = await (await fetch(`${this.r.url}/api/books-for-test`, { headers: this.headers() })).json()
    const binder = findIn(books, v => v.id === sheet.binder && Array.isArray(v.lineup))
    if (!binder) throw new Error(`問いのバインダが見つからない: ${sheet.binder}`)
    for (const entry of binder.lineup as Any[]) {
      const page: string = entry.id ?? entry
      const read = findIn(books, v => v.id === page && v.question !== undefined)
      if (!read) throw new Error(`問いのページが見つからない: ${JSON.stringify(entry).slice(0, 300)}`)
      const options: Any[] = read.choices?.options ?? []
      const pick = options.find(o => o.recommended) ?? options[0]
      await this.act(
        "@matomezu/base:answer-sheet-answer",
        { book: sheet.book, page, answer: planned ? { text: planned } : pick ? { chosen: [pick.id] } : { text: "おまかせします" } },
        { record: sheet.id },
      )
    }
    await this.act("@matomezu/base:answer-sheet-settle", { sheet: sheet.id, book: sheet.book, outcome: "submitted" })
  }

  async note(text: string): Promise<void> {
    const got = await this.act(
      "@matomezu/base:note-add",
      { workroom: this.room, anchors: [this.ticket], text, removeOnRead: false },
      { subject: "@matomezu/taskboard:ticket", record: this.ticket },
    )
    this.noteId = got.note
  }

  async close(c: NonNullable<Seen["closeRequest"]>): Promise<void> {
    await this.act("@matomezu/taskboard:ticket-complete", {}, { record: c.ticket })
  }

  async look(): Promise<Seen> {
    const d = await this.data()
    const of = (kind: string): Any[] => Object.values(d.records[kind] ?? {})
    const sheet = of("@matomezu/base:answer-sheet").find(s => s.state === "answering")
    const close = of("@matomezu/base:close-request").find(c => c.state === "asking")
    const mail = close && of("@matomezu/base:mail").find(m => m.id === close.mail)
    return {
      requested: of("@matomezu/base:participant").find(p => p.state === "requested")?.id,
      ...(sheet ? { sheet: { id: sheet.id, book: sheet.book, binder: sheet.binder } } : {}),
      noteRead: this.noteId !== "" && noteRead(d.recordAnnotations, this.noteId),
      ...(close ? { closeRequest: { id: close.id, ticket: this.ticket, body: mail?.props?.body ?? "" } } : {}),
    }
  }
}

// 木 tree の中で、ok を満たす初めの物
function findIn(tree: unknown, ok: (v: Any) => boolean): Any {
  if (!tree || typeof tree !== "object") return undefined
  if (!Array.isArray(tree) && ok(tree)) return tree
  for (const x of Object.values(tree)) {
    const hit = findIn(x, ok)
    if (hit !== undefined) return hit
  }
  return undefined
}

// アノテーションの中の付箋 id が既読か（既読で消える付箋ではないが、無くなっていても既読とみなす）
function noteRead(tree: unknown, id: string): boolean {
  const note = findIn(tree, v => v.id === id && v.annotation !== undefined)
  return note === undefined || note.props?.readAt !== undefined
}
