// まっさらな環境の利用者役: 画面からチケットを置き、問いに答え、クローズリクエストに応じる。付箋・催促・取り込みの結果の知らせはしない
import { User } from "../tool/user"

// biome-ignore lint/suspicious/noExplicitAny: 画面のデータは、種類ごとの形で読む
type Any = any

export interface BoardTicket {
  id: string
  number: number
  name: string
  lane: string
  assignees: string[]
  completedAt?: string
}

export interface Board {
  requested?: string
  sheets: { id: string; book: string; binder: string }[]
  closing: { id: string; ticket: string }[] // 尋ねているクローズリクエスト
  tickets: BoardTicket[]
}

export class BareUser extends User {
  private lanes: { id: string; name: string }[] = []
  private readonly rooms = new Map<string, string>() // ワークルームの id → 名前

  // 足したときの初めのレーンとプロンプトのままのプロジェクト。管理者の印は触らない（初めに受け入れたワークルームに自動で付く）
  async open(project: string): Promise<void> {
    const made = await this.act("@matomezu/taskboard:project-add", { name: project, prefix: "T-" })
    this.project = made.project
    this.lanes = made.lanes
  }

  async welcome(participant: string, name: string): Promise<string> {
    const got = await this.act(
      "@matomezu/base:participant-accept",
      { newWorkroom: { name, bird: "@matomezu/base:bird-kind-inko" } },
      { record: participant },
    )
    this.rooms.set(got.workroom, name)
    return got.workroom
  }

  // 未着手のレーンに置く。room を渡せば、作業中のレーンに置いて担当に付け、今の作業にする（今の作業は、作業中のレーンにしか置けない）
  async put(t: { name: string; body: string }, room?: string): Promise<void> {
    await this.act("@matomezu/taskboard:ticket-add", {
      project: this.project,
      lane: this.lanes[room ? 1 : 0]?.id,
      ...t,
      ...(room ? { assignees: [room], makeCurrent: true } : {}),
    })
  }

  async workflow(project: string, merge: boolean, review: boolean) {
    await this.prepare(project)
    const data = await this.data()
    this.lanes = data.records["@matomezu/taskboard:project"][this.project].lanes
    const save = (change: object) => this.act("@matomezu/workflow:save", { project: this.project, change })
    await save({ kind: "git", git: merge ? "merge" : "none" })
    await save({ kind: "scene", scene: "review", review: review ? "before" : "never", on: review, text: null })
    if (merge) {
      await this.addTester()
      await save({ kind: "scene", scene: "deliver", git: "merge", on: true,
        text: "The tester automatically merges the prepared T-0001 branch on approval and sends the result. Only the tester may change Git or files. Wait for its confirmation of main." })
    }
  }

  async raw(): Promise<Any> {
    return this.data()
  }

  async board(): Promise<Board> {
    const d = await this.data()
    const of = (kind: string): Any[] => Object.values(d.records[kind] ?? {})
    const lane = (id: string) => this.lanes.find(l => l.id === id)?.name ?? id
    return {
      requested: of("@matomezu/base:participant").find(p => p.state === "requested")?.id,
      sheets: of("@matomezu/base:answer-sheet").filter(s => s.state === "answering"),
      closing: of("@matomezu/base:close-request")
        .filter(c => c.state === "asking")
        .map(c => ({ id: c.id, ticket: c.work.id })),
      tickets: of("@matomezu/taskboard:ticket")
        .map(t => ({
          id: t.id,
          number: t.number,
          name: t.name,
          lane: lane(t.lane),
          assignees: t.assignees.map((a: string) => this.rooms.get(a) ?? a),
          ...(t.completedAt ? { completedAt: t.completedAt } : {}),
        }))
        .sort((a, b) => a.number - b.number),
    }
  }
}
