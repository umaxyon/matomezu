// 常駐からの知らせ（/api/events。internal/server/hub.go）を受ける処理: 名前ごとに形を確かめて、確かめた状態・ホストの様子・送る列に当てる。
// つながりそのものの知らせ（hello・too-many-windows）は serverClient が受ける

import type { UnreadableNotice } from "../core/library-settle"
import type { MatomezuInstance } from "../store/instance"
import type { ForeignChange } from "../store/state"
import type { ConfirmedState } from "./confirmed-state"
import type { HostState } from "./host-state"
import type { Net } from "./net"
import type { SendQueue } from "./send-queue"
import {
  AckSchema,
  AnnotationsSchema,
  BookAnnotationsSchema,
  ChangedSchema,
  HostPeersSchema,
  HostStatusSchema,
  PaneStateSchema,
  ParticipantCallSchema,
  ParticipantLiveSchema,
  ParticipantReadySchema,
  PENDING_MESSAGES,
  PERMISSION_ASKS,
  PluginsSchema,
  RecordAnnotationsSchema,
  RecordedCallSchema,
  ShowSchema,
  TendedRecordsSchema,
  TOOL_DENIALS,
  UpdateStatusSchema,
} from "./server-schemas"
import { showIn } from "./server-view"

export interface ServerEventsDeps {
  net: Net
  confirmed: ConfirmedState
  hostState: HostState
  settle: SendQueue["settle"]
  client: () => string // 常駐が振った窓の id
  instance: () => MatomezuInstance | null
  show: (change?: ForeignChange) => void // 確かめた状態を画面に出す
  tellDeveloperLog: () => void
  reloadWindow: (notice?: UnreadableNotice) => void
}

// 知らせを受ける処理を on で付ける（on は、名前 name の知らせが届くたびに listener を呼ぶ。listener が投げたら、形の合わない知らせとして捨てる）
export function listenServerEvents(
  on: (name: string, listener: (data: string) => void) => void,
  { net, confirmed, hostState, settle, client, instance, show, tellDeveloperLog, reloadWindow }: ServerEventsDeps,
) {
  on("changed", data => {
    const e = ChangedSchema.parse(JSON.parse(data))
    tellDeveloperLog()
    confirmed.applyChanged(e)
    // レコードが変わったときだけ、最後にフォーカスされた窓を受ける（郵便が届いたことを、その窓がマーキーで知らせる）
    if (e.records && e.records.length > 0 && e.window !== undefined) instance()?.setLastWindow(e.window === client())
    // 自分のバルクの答えには、アクションごとの結果と、書庫の履歴に入る分の前と後を添える（先に行わずに送ったアクションの結果と、書庫の履歴の段にする）
    settle(
      e,
      e.results || e.library
        ? { ok: true, ...(e.results ? { results: e.results } : {}), ...(e.library ? { library: e.library } : {}) }
        : undefined,
    )
    const act = e.act
    const foreign = e.client !== client() && e.by !== undefined && act !== undefined
    show(
      foreign
        ? {
            by: e.by as "ai" | "window" | "host",
            act,
            actions: e.actions ?? [],
            ...(e.library ? { library: e.library } : {}),
            ...(e.actionRows ? { actionRows: e.actionRows } : {}),
            pages: e.pages.map(p => p.id),
          }
        : undefined,
    )
  })
  on("update-status", data => hostState.setUpdateStatus(UpdateStatusSchema.parse(JSON.parse(data))))
  on("host-status", data => hostState.applyHostStatus(HostStatusSchema.parse(JSON.parse(data))))
  on("pending-messages", data => hostState.setPendingMessages(PENDING_MESSAGES.parse(JSON.parse(data))))
  on("permission-asks", data => hostState.setPermissionAsks(PERMISSION_ASKS.parse(JSON.parse(data))))
  on("tool-denials", data => hostState.setToolDenials(TOOL_DENIALS.parse(JSON.parse(data))))
  on("host-peers", data => hostState.applyHostPeers(HostPeersSchema.parse(JSON.parse(data))))
  on("annotations", data => {
    const e = AnnotationsSchema.parse(JSON.parse(data))
    confirmed.applyPageAnnotations(e.page, e.annotations)
    show()
  })
  on("record-annotations", data => {
    const e = RecordAnnotationsSchema.parse(JSON.parse(data))
    confirmed.applyRecordAnnotations(e.recordAnnotations)
    show()
  })
  on("book-annotations", data => {
    const e = BookAnnotationsSchema.parse(JSON.parse(data))
    confirmed.applyBookAnnotations(e.bookAnnotations)
    show()
  })
  // 「ブックを出して」: 言われたステージ（分けるなら、分けてできたステージ）でそのブックを開く
  on("show", data => {
    const now = instance()
    if (now) showIn(now, ShowSchema.parse(JSON.parse(data)))
  })
  on("participant-calls", data => {
    const e = ParticipantCallSchema.parse(JSON.parse(data))
    if (confirmed.applyParticipantCall(e.participant, e.at)) show()
  })
  on("participant-ready", data => {
    const e = ParticipantReadySchema.parse(JSON.parse(data))
    if (confirmed.applyParticipantReady(e.participant)) show()
  })
  on("participant-live", data => {
    confirmed.applyParticipantLive(ParticipantLiveSchema.parse(JSON.parse(data)))
    show()
  })
  on("recorded-call", data => {
    confirmed.applyRecordedCall(RecordedCallSchema.parse(JSON.parse(data)))
    show()
  })
  on("developer-log", () => tellDeveloperLog())
  on("tended-records", data => {
    confirmed.applyTendedRecords(TendedRecordsSchema.parse(JSON.parse(data)).records)
    show()
  })
  on("pane", data => net.pane?.told(PaneStateSchema.parse(JSON.parse(data))))
  // 待ちを始め直すためだけに受ける（ブックに触れた時刻 touched は、窓では使わない）
  on("keep", () => {})
  on("touched", () => {})
  // 機能台帳が変わった（台帳アセンブルし直すために窓を読み直す）: 読めない物のフォルダへ移った・戻った物と、版を移し替えたページがあれば、読み直したあとの窓に運ぶ（この窓が設定で無効にして移した物は、確かめたので運ばない）
  on("plugins", data => {
    const told = PluginsSchema.parse(JSON.parse(data))
    const moved = told.by === client() ? [] : (told.moved ?? [])
    const returned = told.returned ?? 0
    const migrated = told.migrated ?? []
    reloadWindow(
      moved.length > 0 || returned > 0 || migrated.length > 0
        ? { moved, returned, ...(migrated.length > 0 ? { migrated } : {}) }
        : undefined,
    )
  })
  on("ack", data => {
    const ack = AckSchema.parse(JSON.parse(data))
    settle(
      { client: client(), seq: ack.seq },
      ack.ok
        ? {
            ok: true,
            ...(ack.results ? { results: ack.results } : {}),
            ...(ack.library ? { library: ack.library } : {}),
          }
        : {
            ok: false,
            reason: ack.reason,
            ...(ack.kind ? { kind: ack.kind } : {}),
            ...(ack.message ? { message: ack.message } : {}),
            ...(ack.permission ? { permission: ack.permission } : {}),
          },
    )
    show()
  })
}
