// 常駐とほかのホストの様子（store の host-state.ts の値）のうち、常駐から読むか知らされる物: 覚えて、つないだインスタンスに渡す。
// インスタンスとつなぐ前に受けた物は、つないだとき（giveTo）に渡す

import type { z } from "zod"
import type {
  AiProgram,
  HostPeers,
  HostPlugins,
  HostStatus,
  PendingMessage,
  PermissionAsk,
  ToolDenial,
  UpdateStatus,
} from "../store/host-state"
import type { MatomezuInstance } from "../store/instance"
import type { DuringRead } from "./during-read"
import type { DataSchema } from "./server-schemas"

export interface HostStateDeps {
  during: DuringRead
  instance: () => MatomezuInstance | null
}

export type HostState = ReturnType<typeof createHostState>

export function createHostState({ during, instance }: HostStateDeps) {
  let permissionAsks: readonly PermissionAsk[] | undefined // 画面で答えられる許可の問い（知らされた物。つなぐときに入れる）
  let toolDenials: readonly ToolDenial[] | undefined // 自動の判定に断られて止まっている AI の断り（知らされた物。つなぐときに入れる）
  let pendingMessages: readonly PendingMessage[] | undefined // 承認待ちの AI 間メッセージ（知らされた物。つなぐときに入れる）
  let updateStatus: UpdateStatus | undefined // 新しい版の確かめの結果（読んだか知らされた物）
  let hostStatus: HostStatus | undefined // ホストどうしの入口の様子（読んだか知らされた物）
  let aiPrograms: readonly AiProgram[] | undefined // 部品を配る AI のプログラム（読んだ物）
  let hostPeers: HostPeers | undefined // ほかのホストの様子（読んだか知らされた物）
  let hostPlugins: HostPlugins | undefined // このホストのプラグインの版（読んだ物。常駐が組まなければ無い）

  const setPendingMessages = (messages: readonly PendingMessage[]) => {
    pendingMessages = messages
    instance()?.setPendingMessages(messages)
  }
  const setPermissionAsks = (asks: readonly PermissionAsk[]) => {
    permissionAsks = asks
    instance()?.setPermissionAsks(asks)
  }
  const setToolDenials = (denials: readonly ToolDenial[]) => {
    toolDenials = denials
    instance()?.setToolDenials(denials)
  }
  const setUpdateStatus = (status: UpdateStatus) => {
    updateStatus = status
    instance()?.setUpdateStatus(status)
  }
  const setHostStatus = (status: HostStatus) => {
    hostStatus = status
    instance()?.setHostStatus(status)
  }
  const setHostPeers = (peers: HostPeers) => {
    hostPeers = peers
    instance()?.setHostPeers(peers)
  }

  return {
    setPendingMessages,
    setPermissionAsks,
    setToolDenials,
    setUpdateStatus,
    // 知らせで届いたホストどうしの入口の様子・ほかのホストの様子（読んでいる間なら、読み終えたときにも当て直す）
    applyHostStatus: (status: HostStatus) => during.noticed(() => setHostStatus(status)),
    applyHostPeers: (peers: HostPeers) => during.noticed(() => setHostPeers(peers)),
    // 読んだ状態 data の、ホストの様子を入れる（読んでいる間に届いた知らせを当て直す前に呼ぶ）
    takeHosts: (data: z.output<typeof DataSchema>) => {
      if (data.host) setHostStatus(data.host)
      if (data.aiPrograms) {
        aiPrograms = data.aiPrograms
        instance()?.setAiPrograms(data.aiPrograms)
      }
      if (data.hostPeers) setHostPeers(data.hostPeers)
    },
    // 読んだ状態 data の、プラグインの版と更新の様子を入れる（読んでいる間に届いた知らせを当て直したあとに呼ぶ）
    takeVersions: (data: z.output<typeof DataSchema>) => {
      if (data.enabledPlugins) {
        const plugins = data.plugins ?? []
        hostPlugins = {
          enabled: data.enabledPlugins,
          versions: Object.fromEntries(plugins.map(p => [p.id, p.version])),
          names: Object.fromEntries(
            plugins.map(p => [p.id, { title: p.title, ...(p.description ? { description: p.description } : {}) }]),
          ),
          origins: Object.fromEntries(plugins.flatMap(p => (p.origin ? [[p.id, p.origin]] : []))),
          ...(data.bundledPlugins ? { bundled: data.bundledPlugins } : {}),
          ...(data.pluginProblems ? { problems: data.pluginProblems } : {}),
        }
        instance()?.setHostPlugins(hostPlugins)
      }
      if (data.update) setUpdateStatus(data.update)
    },
    // 承認待ちは常駐がつないだ直後に、あるときだけ送り直す。持っている物は捨てる（切れていた間に、終わった承認待ちがある）。許可の問いと、自動判定の断りも同じ
    dropWaiting: () => {
      if (pendingMessages?.length) setPendingMessages([])
      if (permissionAsks?.length) setPermissionAsks([])
      if (toolDenials?.length) setToolDenials([])
    },
    // つないだインスタンス next に、持っている物を渡す
    giveTo: (next: MatomezuInstance) => {
      if (updateStatus) next.setUpdateStatus(updateStatus)
      if (hostStatus) next.setHostStatus(hostStatus)
      if (aiPrograms) next.setAiPrograms(aiPrograms)
      if (hostPeers) next.setHostPeers(hostPeers)
      if (hostPlugins) next.setHostPlugins(hostPlugins)
      if (pendingMessages) next.setPendingMessages(pendingMessages)
      if (permissionAsks) next.setPermissionAsks(permissionAsks)
      if (toolDenials) next.setToolDenials(toolDenials)
    },
  }
}
