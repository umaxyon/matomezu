// 常駐への頼みのうち、確かめた状態を読まない物（ServerRequests）と、常駐につながる前の画面コードの打ち込み。
// ブックのデータを変える頼みは、serverClient の sendWrite・sendWriteBody を通す（データの形が違う常駐につながった間は送らない）。
// ペアリングしたホストの頼み・更新・読むだけの頼みは、データの形に依らないので直に送る。
// バックアップを取る頼みとその設定・実行ログを消す頼み・インポートをやめる頼みも、ブックのデータを変えないので直に送る。
// 頼みのほかに閉包の口を使うのは 2 つ: checkUpdate は答えの様子を updated で渡し、disableScreenPlugins は無効にできたら窓を読み直す（reloadWindow）

import { fail } from "../core/errors"
import { BROKEN } from "../core/folders"
import { NOT_INSIDE, PURGED } from "../core/library-settle"
import type {
  ArchiveWatch,
  BackupList,
  BrowserCode,
  BrowserListed,
  HostRequest,
  Staged,
  UpdateStatus,
} from "../store/host-state"
import { readArchiveAnswer } from "./archive-stream"
import type { ServerRequests } from "./client"
import { browserNet, type Net } from "./net"
import { pluginFileReader, pluginFileUrl } from "./plugin-files"
import { readPluginImage } from "./plugin-image"
import { WIDE_SEARCH_ANSWER, wideSearchParams } from "./search"
import {
  ARCHIVE_PREVIEW_ANSWER,
  ASSET_PAGES_ANSWER,
  ASSET_PUT,
  BACKUP_CONFIGURED,
  BACKUP_RESTORING,
  BackupListSchema,
  BrowserCodeSchema,
  BrowsersInUseSchema,
  CANCEL_ARCHIVE_ANSWER,
  CARRY_PACKED,
  DENIED_CALL_ANSWER,
  DeveloperLogSchema,
  EXPORT_ARCHIVE_ANSWER,
  IF_UNINSTALLED_ANSWER,
  IMPORT_ARCHIVE_ANSWER,
  MESSAGE_ANSWER,
  MOVED_IF_OFF_ANSWER,
  movedOf,
  OkSchema,
  PAGE_USERS_ANSWER,
  PERMISSION_CALL_ANSWER,
  PURGE_ANSWER,
  RUN_UPDATE_ANSWER,
  SCREEN_PLUGINS_DISABLED,
  STAGE_ANSWER,
  UNINSTALL_ANSWER,
  UPDATE_LOG_ANSWER,
  UpdateStatusSchema,
} from "./server-schemas"

// ほかのホストについての頼みごとの、常駐の口（internal/server/server.go）
const HOSTS_PATHS: Record<HostRequest["kind"], string> = {
  pair: "api/hosts/pair",
  "end-pairing": "api/hosts/pair/end",
  check: "api/hosts/check",
  discover: "api/hosts/discover",
  "repick-port": "api/hosts/port",
  "repick-screen-port": "api/screen/port",
  "restart-wsl-proxy": "api/hosts/wsl-proxy",
  firewall: "api/hosts/firewall",
  "drop-held": "api/hosts/held/drop",
}

// browserCodeRedeemer は、この窓が画面コードを打てるなら（HTTPS で開いた窓。ほかのマシンのブラウザ）、打って画面 cookie を受ける物（redeemBrowserCode）。打てなければ無し
export const browserCodeRedeemer = (): { redeemCode?: (code: string) => Promise<boolean> } =>
  location.protocol === "https:" ? { redeemCode: code => redeemBrowserCode(code) } : {}

// redeemBrowserCode は、画面 cookie の無いブラウザが、画面コード code を打って画面 cookie を受ける（POST cookie/code）。受けたら true。
// 違う・期限切れなら false（違った回数は常駐が数える）、つながらなければ投げる
async function redeemBrowserCode(code: string, net: Net = browserNet): Promise<boolean> {
  const res = await net.fetch("cookie/code", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  })
  if (!res.ok) fail("E422", { request: "redeem", status: `${res.status}` })
  return OkSchema.parse(await res.json()).ok
}

// アーカイブのHTTP レスポンス res から読む結果（進み具合は watch に知らせる）。途中で切れたら code を投げる
const answerOf = async (res: Response, watch: ArchiveWatch | undefined, code: "E446" | "E447") =>
  (await readArchiveAnswer(res, watch?.told).catch(() => null)) ?? fail(code, { status: "no answer" })

// 常駐が行えなかったときの、答えに添えたわけ
const failureOf = (answer: unknown): string => {
  const error = (answer as { error?: unknown } | null)?.error
  return typeof error === "string" ? error : "not an answer"
}

// 確かめた状態を読まない頼み（serverClient が作り、HostClient に混ぜる）
export function serverRequests(
  net: Net,
  deps: {
    sendWrite: (path: string, body: unknown) => Promise<Response | null>
    sendWriteBody: (path: string, type: string, body: BodyInit, signal?: AbortSignal) => Promise<Response | null>
    updated: (status: UpdateStatus) => void // 新しい版の確かめの答えを、閉包が覚えてインスタンスに入れる
    reloadWindow: () => void
  },
): ServerRequests {
  const { sendWrite, sendWriteBody } = deps
  // データの形に依らない JSON の頼みを直に送る（つながらなければ null）
  const post = (path: string, body: unknown) =>
    net
      .fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .catch(() => null)
  return {
    disableScreenPlugins: async plugins => {
      const res = await sendWrite("api/screen-plugins/disable", {
        plugins: plugins.map(p => ({ id: p.name, reason: p.reason })),
      })
      if (!res) return { state: "unreachable" }
      if (!res.ok) fail("E405", { status: `${res.status}` })
      const answer = SCREEN_PLUGINS_DISABLED.parse(await res.json())
      if (!answer.ok) return { state: "refused", id: answer.id, reason: answer.reason }
      deps.reloadWindow()
      return { state: "disabled" }
    },
    checkUpdate: async () => {
      const res = await post("api/update/check", {})
      if (!res?.ok) fail("E410", { status: res ? `${res.status}` : "no answer" })
      deps.updated(UpdateStatusSchema.parse(await res.json()))
    },
    runUpdate: async () => {
      const res = await post("api/update/run", {})
      if (!res?.ok) fail("E429", { status: res ? `${res.status}` : "no answer" })
      return RUN_UPDATE_ANSWER.parse(await res.json()).ok
    },
    updateLog: async () => {
      const res = await net.fetch("api/update/log").catch(() => null)
      if (!res?.ok) fail("E430", { status: res ? `${res.status}` : "no answer" })
      return UPDATE_LOG_ANSWER.parse(await res.json()).log
    },
    backups: async () => {
      const res = await net.fetch("api/backup").catch(() => null)
      if (!res?.ok) fail("E444", { request: "list", status: res ? `${res.status}` : "no answer" })
      return BackupListSchema.parse(await res.json())
    },
    takeBackup: async (): Promise<BackupList> => {
      const res = await post("api/backup/take", {})
      if (!res?.ok) fail("E444", { request: "take", status: res ? `${res.status}` : "no answer" })
      return BackupListSchema.parse(await res.json())
    },
    configureBackups: async settings => {
      const res = await post("api/backup/settings", settings)
      if (!res?.ok) fail("E444", { request: "configure", status: res ? `${res.status}` : "no answer" })
      return BACKUP_CONFIGURED.parse(await res.json())
    },
    restoreBackup: async name => {
      const res = await sendWrite("api/backup/restore", { name })
      if (!res?.ok) fail("E444", { request: "restore from", status: res ? `${res.status}` : "no answer" })
      return BACKUP_RESTORING.parse(await res.json())
    },
    developerLog: async (epoch, after) => {
      const res = await net.fetch(`api/developer-log?epoch=${epoch}&after=${after}`).catch(() => null)
      if (!res?.ok) fail("E465", { request: "read", status: res ? `${res.status}` : "no answer" })
      return DeveloperLogSchema.parse(await res.json())
    },
    clearDeveloperLog: async () => {
      const res = await post("api/developer-log/clear", {})
      if (!res?.ok) fail("E465", { request: "clear", status: res ? `${res.status}` : "no answer" })
    },
    exportArchive: async (subject, id, watch) => {
      const query = new URLSearchParams({ subject, id })
      const res = await net.fetch(`api/archive?${query}`, { signal: watch?.signal }).catch(() => null)
      if (!res?.ok) fail("E446", { status: res ? `${res.status}` : "no answer" })
      const { answer, rest } = await answerOf(res, watch, "E446")
      if (!EXPORT_ARCHIVE_ANSWER.safeParse(answer).success) fail("E446", { status: failureOf(answer) })
      const zip = await new Response(rest, { headers: { "Content-Type": "application/zip" } }).blob().catch(() => null)
      return zip ?? fail("E446", { status: "cut off" })
    },
    previewArchive: async (file, edits, watch) => {
      const query = new URLSearchParams({ edits: JSON.stringify(edits) })
      const res = await net
        .fetch(`api/archive/preview?${query}`, {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: file,
          signal: watch?.signal,
        })
        .catch(() => null)
      if (!res?.ok) fail("E447", { status: res ? `${res.status}` : "no answer" })
      const { answer } = await answerOf(res, watch, "E447")
      const read = ARCHIVE_PREVIEW_ANSWER.safeParse(answer)
      return read.success ? read.data : fail("E447", { status: failureOf(answer) })
    },
    importArchive: async (file, edits, replace, watch) => {
      const name = crypto.randomUUID()
      const query = new URLSearchParams({ edits: JSON.stringify(edits), replace: replace ? "1" : "0", import: name })
      // やめる合図で常駐にやめさせる（頼みが届く前でもよい）。何も変えずに終わると決まれば送るのをやめ、書き込みを始めていたら、入ったかの答えを待つ
      const sending = new AbortController()
      const stop = async () => {
        const res = await post("api/archive/cancel", { import: name })
        const read = res?.ok ? CANCEL_ARCHIVE_ANSWER.safeParse(await res.json().catch(() => null)) : undefined
        if (read?.data?.stopped) sending.abort()
      }
      if (watch?.signal?.aborted) return { ok: false, reason: "cancelled" }
      watch?.signal?.addEventListener("abort", stop)
      try {
        const res = await sendWriteBody(`api/archive/import?${query}`, "application/octet-stream", file, sending.signal)
        if (sending.signal.aborted) return { ok: false, reason: "cancelled" }
        if (!res?.ok) fail("E448", { status: res ? `${res.status}` : "no answer" })
        const got = await readArchiveAnswer(res, watch?.told).catch(() => null)
        if (sending.signal.aborted) return { ok: false, reason: "cancelled" }
        const read = IMPORT_ARCHIVE_ANSWER.safeParse(got?.answer)
        return read.success ? read.data : fail("E448", { status: got ? failureOf(got.answer) : "no answer" })
      } finally {
        watch?.signal?.removeEventListener("abort", stop)
      }
    },
    askHosts: async request => {
      const { kind, ...body } = request
      const res = await post(HOSTS_PATHS[kind], body)
      if (!res?.ok) fail("E413", { request: kind, status: res ? `${res.status}` : "no answer" })
    },
    browserCode: async (): Promise<BrowserCode> => {
      const res = await sendWrite("api/screen/code", {})
      if (!res?.ok) fail("E422", { request: "code", status: res ? `${res.status}` : "no answer" })
      return BrowserCodeSchema.parse(await res.json())
    },
    browsersInUse: async (): Promise<readonly BrowserListed[]> => {
      const res = await net.fetch("api/screen/browsers").catch(() => null)
      if (!res?.ok) fail("E422", { request: "list", status: res ? `${res.status}` : "no answer" })
      return BrowsersInUseSchema.parse(await res.json()).browsers
    },
    revokeBrowser: async id => {
      const res = await sendWrite("api/screen/browsers/revoke", { id })
      if (!res?.ok) fail("E422", { request: "revoke", status: res ? `${res.status}` : "no answer" })
      return OkSchema.parse(await res.json()).ok
    },
    openUsualBrowser: async () => {
      const res = await post("api/pane/open", {})
      if (!res?.ok) fail("E472", { status: res ? `${res.status}` : "no answer" })
      if (!OkSchema.parse(await res.json()).ok) fail("E472", { status: "no browser" })
    },
    answerMessage: async (id, answer) => {
      const res = await sendWrite(`api/message/${answer}`, { id })
      if (!res?.ok) fail("E415", { id, answer, status: res ? `${res.status}` : "no answer" })
      MESSAGE_ANSWER.parse(await res.json())
    },
    permissionCall: async id => {
      const res = await net.fetch(`api/permission-asks/${encodeURIComponent(id)}`).catch(() => null)
      if (!res?.ok) fail("E460", { id, request: "read", status: res ? `${res.status}` : "no answer" })
      return PERMISSION_CALL_ANSWER.parse(await res.json()).call
    },
    answerPermission: async (id, answer) => {
      const res = await sendWrite("api/permission-asks/answer", { id, ...answer })
      if (!res?.ok) fail("E460", { id, request: "answer", status: res ? `${res.status}` : "no answer" })
      MESSAGE_ANSWER.parse(await res.json())
    },
    deniedCall: async id => {
      const res = await net.fetch(`api/tool-denials/${encodeURIComponent(id)}`).catch(() => null)
      if (!res?.ok) fail("E461", { id, request: "read", status: res ? `${res.status}` : "no answer" })
      const answer = DENIED_CALL_ANSWER.parse(await res.json())
      return answer.ok ? { call: answer.call, why: answer.why } : undefined
    },
    dismissDenial: async id => {
      const res = await sendWrite("api/tool-denials/dismiss", { id })
      if (!res?.ok) fail("E461", { id, request: "dismiss", status: res ? `${res.status}` : "no answer" })
      MESSAGE_ANSWER.parse(await res.json())
    },
    uninstallPlugin: async id => {
      const res = await sendWrite("api/screen-plugins/uninstall", { id })
      if (!res?.ok) fail("E427", { id, status: res ? `${res.status}` : "no answer" })
      const answer = UNINSTALL_ANSWER.parse(await res.json())
      return answer.ok ? { state: "uninstalled" } : { state: "refused", reason: answer.reason }
    },
    ifUninstalled: async id => {
      const res = await sendWrite("api/screen-plugins/if-uninstalled", { id })
      if (!res?.ok) fail("E428", { id, status: res ? `${res.status}` : "no answer" })
      const answer = IF_UNINSTALLED_ANSWER.parse(await res.json())
      return {
        moved: answer.ok ? movedOf(answer.moved) : BROKEN,
        stops: answer.stops ?? [],
        annotations: answer.annotations,
      }
    },
    stagePlugin: async source => {
      const res =
        "text" in source
          ? await sendWrite("api/screen-plugins/stage-source", { text: source.text })
          : "bundled" in source
            ? await sendWrite("api/screen-plugins/stage-source", { source: { kind: "bundled", id: source.bundled } })
            : await sendWriteBody("api/screen-plugins/stage-zip", "application/octet-stream", source.zip)
      if (!res?.ok) fail("E441", { status: res ? `${res.status}` : "no answer" })
      const answer = STAGE_ANSWER.parse(await res.json())
      if (!answer.ok) return { state: answer.reason } satisfies Staged
      const { moved, broken, ...plugin } = answer.plugin
      return { state: "staged", plugin: { ...plugin, moved: broken ? BROKEN : movedOf(moved) } }
    },
    installStaged: async (staged, id) => {
      const res = await sendWrite("api/screen-plugins/install", { staged, id })
      if (!res?.ok) fail("E442", { id, status: res ? `${res.status}` : "no answer" })
      const answer = UNINSTALL_ANSWER.parse(await res.json())
      return answer.ok ? { state: "installed" } : { state: "refused", reason: answer.reason }
    },
    unstagePlugin: async staged => {
      await sendWrite("api/screen-plugins/unstage", { staged })
    },
    purgeUnreadable: async id => {
      const res = await sendWrite("api/unreadable/purge", { id })
      if (!res?.ok) fail("E407", { id, status: res ? `${res.status}` : "no answer" })
      return PURGE_ANSWER.parse(await res.json()).ok ? PURGED : NOT_INSIDE
    },
    movedIfOff: async ids => {
      const res = await post("api/unreadable/if-off", { ids })
      if (!res?.ok) fail("E408", { status: res ? `${res.status}` : "no answer" })
      const answer = MOVED_IF_OFF_ANSWER.parse(await res.json())
      return {
        moved: answer.ok ? movedOf(answer.moved) : BROKEN,
        stops: answer.stops ?? [],
      }
    },
    pageUsers: async ids => {
      const res = await post("api/page-users", { ids })
      if (!res?.ok) fail("E419", { status: res ? `${res.status}` : "no answer" })
      return PAGE_USERS_ANSWER.parse(await res.json())
    },
    assetPages: async asset => {
      const res = await post("api/asset-pages", { asset })
      if (!res?.ok) fail("E420", { status: res ? `${res.status}` : "no answer" })
      return ASSET_PAGES_ANSWER.parse(await res.json()).pages
    },
    putAsset: async bytes => {
      const res = await sendWriteBody("api/assets", "application/octet-stream", bytes)
      if (!res?.ok) fail("E417", { status: res ? `${res.status}` : "no answer" })
      return ASSET_PUT.parse(await res.json())
    },
    packCarryFile: async entry => {
      const res = await sendWrite("api/carry-files", { entry })
      if (!res?.ok) fail("E467", { id: entry, status: res ? `${res.status}` : "no answer" })
      return CARRY_PACKED.parse(await res.json())
    },
    assetUrl: id => `api/assets/${encodeURIComponent(id)}`,
    pluginFileUrl,
    readPluginImage: (plugin, file) => readPluginImage(plugin, file, url => net.fetch(url, { redirect: "error" })),
    readPluginFile: pluginFileReader(pluginFileUrl, url => net.fetch(url)),
    assetType: async id => {
      const res = await net.fetch(`api/assets/${encodeURIComponent(id)}`, { method: "HEAD" }).catch(() => null)
      return res?.ok ? (res.headers.get("Content-Type") ?? undefined) : undefined
    },
    search: async q => {
      const res = await net.fetch(`api/search?${wideSearchParams(q)}`)
      if (!res.ok) fail("E403", { status: `${res.status}` })
      return WIDE_SEARCH_ANSWER.parse(await res.json())
    },
  }
}
