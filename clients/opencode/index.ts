// opencode のプラグイン（V2）: opencode のサーバー（opencode serve --service）のプロセスの中で動き、会話を開いたフォルダごとに setup が 1 回ずつ走る。
// - 起こす知らせ: opencode のサーバーのプロセスに、使う matomezu ごとに 1 本だけ matomezu opencode watch を起こし、知らせを matomezu opencode deliver で会話に渡させる
//   （どのフォルダの setup からでも同じ 1 本を使い、最後の後始末で止める。--host はこのプロセスの id で、MCP の親と同じ）。終わったら間をおいて立て直し、それでも続かなければ、利用者の発言のターンに AI に伝える
// - ターンの始まり（prompt のフック）: matomezu opencode hook prompt を呼び（待つアノテーションは matomezu が添える）、
//   AI に足す文を、その会話の文脈の項目（instructions の entry）に入れ、題名があれば会話の題名にする
// - 起こす知らせで始まったターン（synthetic の入力。prompt のフックは走らない）: 最初のモデルの呼び出しの context のフックで、--woken を付けて同じことをする
// - コンテキストの量（session.step.started と session.step.ended）: 直近の量とモデルの上限を matomezu opencode hook context-use で知らせる
// - モデル（context のフック）: 会話のモデルを、ターンの頭と、変わったときに matomezu opencode hook model で知らせる（届かなければ次の呼び出しで送り直す）
// - 参加を伝える文: ターンごとの文とは別の文脈の項目に持ち続ける（ターンごとの項目は足す文が無いターンに消すので、opencode が「無視せよ」と会話に足す）。
//   会話のコンパクト（compaction のフックで印を付ける）のあとの最初のモデルの呼び出しで、matomezu opencode hook compacted で取り直して置き換える
// - 利用者に見せる文（hook prompt の答えの message）: プラグインの RPC の知らせで、その会話を開いている TUI に渡す（TUI のプラグイン tui.ts がトーストで出す）
// - 置き換えた会話（RPC のメソッド left・arrived）: TUI のプラグインが、/new と /clear で離れた会話と、そのあと開いた会話を渡す。
//   新しい会話の最初のターンで、置き換えた前の会話を hook prompt に添える（replaced.ts）
// - 出ていない会話（RPC のメソッド shown）: TUI のプラグインが出している会話を間をおいて渡す。どの TUI にもデスクトップ版のタブにも出ていない会話の集まりを、
//   matomezu opencode hook offscreen で matomezu に送る（offscreen.ts。ターンの始まりとモデルの呼び出しも、会話が動いた印にする）
// - クリアを引き受けられる会話（RPC のメソッド clearable）: TUI とデスクトップ版の画面の部品（gui/）が間をおいて渡す。その集まりを watch の標準入力で
//   matomezu に送り、画面の無い会話のクリアの頼みを初めから断らせる（clearable.ts）
// - MCP: matomezu の MCP を、フォルダごとに "matomezu" の名で足す（開くフォルダが matomezu のリポジトリなら、開発の常駐を選ぶ）
// 親を持つ会話（サブエージェントの会話）では、ターンの始まりとモデルを行わない（Claude Code はサブエージェントのターンでフックを呼ばない）
// どの matomezu を呼ぶかは findMatomezu が決める。見つからなければ、端末で実行する open のスキルだけを登録する。PATH に入口はあるが本体が分からなければ、ターンの始まりにその訳を AI に伝えるだけ（tellMissing）
import { Rpc } from "@opencode/plugin/rpc"
import { Schema } from "effect"
import {
  addUpdates,
  clearsOf,
  compactedTurn,
  findMatomezu,
  ignore,
  type McpServer,
  mcpServer,
  noteClearable,
  onCompaction,
  openSkill,
  quietly,
  replaced,
  type Say,
  seen,
  sendModel,
  startOffscreen,
  startWatch,
  type ToolAfterEvent,
  talked,
  tellMissing,
  textsOf,
  toolEdited,
  toolUsed,
  type UsageApi,
  watchUsage,
  wokenTurn,
  worktreeTurn,
} from "./matomezu"
import {
  ARRIVED_METHOD,
  type ArrivedData,
  CLAIM_METHOD,
  CLEAR_EVENT,
  CLEARABLE_METHOD,
  type ClearableData,
  type ClearData,
  FAILED_METHOD,
  LEFT_METHOD,
  type LeftData,
  MESSAGE_EVENT,
  type MessageData,
  MOVED_EVENT,
  RPC_ID,
  SHOWN_METHOD,
  type ShownData,
} from "./names"
import { onActive, onShown } from "./offscreen"
import { onArrived, onLeft } from "./replaced"

// TUI とのやり取りの RPC: 利用者に見せる文を TUI に届ける知らせと、TUI が離れた会話・出している会話を受けるメソッド
const done = Schema.Struct({})
const clearData = Schema.Struct({ sessionID: Schema.String, request: Schema.String })
const notices = Rpc.define({
  id: RPC_ID,
  methods: {
    [CLAIM_METHOD]: { input: clearData, output: Schema.Struct({ text: Schema.String }) },
    [FAILED_METHOD]: { input: clearData, output: done },
    [CLEARABLE_METHOD]: { input: Schema.Struct({ sessions: Schema.Array(Schema.String) }), output: done },
    [LEFT_METHOD]: { input: Schema.Struct({ tui: Schema.String, from: Schema.String }), output: done },
    [ARRIVED_METHOD]: {
      input: Schema.Struct({ tui: Schema.String, sessionID: Schema.String, from: Schema.String }),
      output: done,
    },
    [SHOWN_METHOD]: { input: Schema.Struct({ sessionID: Schema.String }), output: done },
  },
  events: {
    [CLEAR_EVENT]: { schema: clearData },
    [MOVED_EVENT]: { schema: clearData },
    [MESSAGE_EVENT]: { schema: Schema.Struct({ sessionID: Schema.String, message: Schema.String }) },
  },
})

type Context = UsageApi & {
  tool?: { hook(name: "execute.after", fn: (e: ToolAfterEvent) => Promise<void>): Promise<unknown> }
  skill?: { transform(fn: (draft: { add(skill: typeof openSkill): void }) => void): Promise<unknown> }
  mcp: { transform(fn: (draft: { set(name: string, server: McpServer): void }) => void): Promise<unknown> }
  rpc: {
    register(
      definition: typeof notices,
      handlers: {
        [CLAIM_METHOD]: (input: ClearData) => Promise<object>
        [FAILED_METHOD]: (input: ClearData) => Promise<object>
        [CLEARABLE_METHOD]: (input: ClearableData) => Promise<object>
        [LEFT_METHOD]: (input: LeftData) => Promise<object>
        [ARRIVED_METHOD]: (input: ArrivedData) => Promise<object>
        [SHOWN_METHOD]: (input: ShownData) => Promise<object>
      },
    ): Promise<{
      dispose(): Promise<unknown>
      events: { emit(name: string, data: MessageData | ClearData): Promise<unknown> }
    }>
  }
}

export default {
  id: "matomezu",
  async setup(ctx: Context) {
    await quietly(() => ctx.skill?.transform(draft => draft.add(openSkill)))
    const m = await findMatomezu(ctx.location?.directory ?? process.cwd())
    if (m === undefined) return ignore
    if ("missing" in m) {
      await ctx.session.hook("prompt", e => quietly(() => tellMissing(ctx.session, m, e)))
      return ignore
    }
    await quietly(() => ctx.mcp.transform(draft => draft.set("matomezu", mcpServer(m))))
    const rpc = await ctx.rpc
      .register(notices, {
        [CLAIM_METHOD]: async input => ({ text: clearsOf(m)?.claim(input) ?? "" }),
        [FAILED_METHOD]: async input => {
          clearsOf(m)?.failed(input)
          return {}
        },
        [CLEARABLE_METHOD]: async input => {
          // 画面に開いている会話は、寝かせない（TUI に出たあとデスクトップ版で開いた会話は、shown が来なくなる）
          for (const id of input.sessions) onActive(seen(), id)
          noteClearable(input.sessions)
          return {}
        },
        [LEFT_METHOD]: async input => {
          onLeft(replaced(), input)
          return {}
        },
        [ARRIVED_METHOD]: async input => {
          onArrived(replaced(), input)
          return {}
        },
        [SHOWN_METHOD]: async input => {
          onShown(seen(), input.sessionID)
          return {}
        },
      })
      .catch(() => undefined)
    const say: Say = async (sessionID, message) => rpc?.events.emit(MESSAGE_EVENT, { sessionID, message })
    const usage = new AbortController()
    const turns = new Set<string>()
    const offer = rpc ? (event: string, data: ClearData) => rpc.events.emit(event, data) : undefined
    void quietly(() => watchUsage(ctx, m, usage.signal, undefined, offer, turns))
    const stopWatch = startWatch(m)
    const stopOffscreen = startOffscreen(m)
    await ctx.session.hook("prompt", e => {
      onActive(seen(), e.sessionID)
      turns.add(e.sessionID)
      return quietly(() => talked(ctx.session, m, say, e))
    })
    await ctx.session.hook("context", async e => {
      onActive(seen(), e.sessionID)
      // 起こす知らせで始まったターンでは、prompt のフックが走らない
      turns.add(e.sessionID)
      const compacted = await textsOf(() => compactedTurn(ctx.session, m, e))
      const woken = await textsOf(() => wokenTurn(ctx.session, m, say, e))
      // モデルを呼ぶたびに走るので、モデルの知らせは待たせない。起こす知らせのターンの頭でも送るよう、wokenTurn のあとに呼ぶ
      void quietly(() => sendModel(ctx.session, m, e))
      // 足すのは、会話の最後の物を見る wokenTurn のあと
      addUpdates(e, [...compacted, ...woken, ...worktreeTurn(e)])
    })
    const directory = ctx.location?.directory ?? process.cwd()
    // ツールのフックの無い opencode では、使い終わりも編集も知らせない
    await ctx.tool?.hook("execute.after", e => {
      // ツールを使うたびに走るので、使い終わりの知らせは待たせない
      void toolUsed(ctx.session, m, e.sessionID)
      return quietly(() => toolEdited(ctx.session, m, e, directory))
    })
    await ctx.session.hook("compaction", async e => onCompaction(e.sessionID))
    return () => {
      usage.abort()
      stopWatch()
      stopOffscreen()
      void quietly(() => rpc?.dispose())
    }
  },
}
