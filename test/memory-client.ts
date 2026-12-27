// メモリに持つホストクライアント（テストでホストの代わりに使う）: 残したものは読み直すと消える。
// アクションは画面の中で済み、変わったブック（ゴミ箱のブックも）と設定をそのまま覚え、ゴミ箱から消したブックは忘れる（persist）

import { recordContext } from "../web/src/core/ai-list"
import { fail } from "../web/src/core/errors"
import { NOT_INSIDE } from "../web/src/core/library-settle"
import type { Book } from "../web/src/core/schema/book"
import type { Settings } from "../web/src/core/settings"
import type { WideSearchAnswer, WideSearchHit, WideSearchQuery } from "../web/src/core/wide-search"
import type { HostClient } from "../web/src/host-client/client"
import { pluginFileReader, pluginFileUrl } from "../web/src/host-client/plugin-files"
import type { MatomezuInstance } from "../web/src/store/instance"
import { persist } from "./persist"
import { worldRows } from "./support"

export interface MemoryClient extends HostClient {
  books: ReadonlyMap<string, Book> // 残したブック（最初に渡したものも）
  settings: Settings | undefined // 残した設定
}

// 横断検索のメモリ版: つながっているインスタンスのレコードから、searchTexts を書いた種類を部分一致（大文字小文字は区別しない）で探す。
// 並びはレコードの並び、載せない物の扱い（unlisted）は見ない（全部含める）
function searchIn(instance: MatomezuInstance | undefined, q: WideSearchQuery): WideSearchAnswer {
  if (!instance) return { total: 0, hits: [] }
  const core = instance.catalog.core
  const records = instance.state.getState().records
  const terms = q.terms.map(t => t.toLowerCase())
  const hits: WideSearchHit[] = []
  for (const [kind, table] of Object.entries(records)) {
    const def = core.subjects.get(kind)
    if (!def?.searchTexts || (q.kinds && !q.kinds.includes(kind))) continue
    for (const [id, record] of Object.entries(table)) {
      const parsed = record as never
      const texts = def.searchTexts(parsed)
      const found = (["title", "body"] as const).flatMap(part => {
        const text = texts[part] ?? ""
        const at = Math.min(...terms.map(t => text.toLowerCase().indexOf(t)).filter(i => i >= 0))
        return Number.isFinite(at) ? [{ part, snippet: text.slice(Math.max(0, at - 20), at + 40) }] : []
      })[0]
      if (!found) continue
      const parent = def.refers?.(parsed)[0]
      const parentDef = parent ? core.subjects.get(parent.subject) : undefined
      const parentRecord = parent ? records[parent.subject]?.[parent.id] : undefined
      const label =
        texts.title ||
        (parentDef?.searchTexts && parentRecord ? parentDef.searchTexts(parentRecord as never).title : undefined)
      hits.push({
        kind,
        id,
        part: found.part,
        brief:
          def.aiBrief?.(
            parsed,
            recordContext(core, def, parsed, (s, i) => records[s]?.[i]),
          ) ?? id,
        snippet: found.snippet,
        ...(label ? { label } : {}),
        ...(parent && core.subjects.get(parent.subject)?.searchTexts
          ? { of: { kind: parent.subject, id: parent.id } }
          : {}),
      })
    }
  }
  const from = q.offset ?? 0
  const limit = q.limit ?? 20
  const page = hits.slice(from, from + limit)
  const rest = hits.length - from - page.length
  return { total: hits.length, hits: page, ...(rest > 0 ? { more: rest, next: from + page.length } : {}) }
}

export function memoryClient(books: readonly Book[] = [], settings?: Settings): MemoryClient {
  const kept = new Map(books.map(b => [b.id, b]))
  let connected: MatomezuInstance | undefined
  const assets: Blob[] = []
  const host: MemoryClient = {
    books: kept,
    settings,
    log: (text, ...more) => console.error(text, ...more),
    load: async () => ({
      saved: worldRows([...kept.values()]),
      settings: host.settings,
      plugins: [],
      failed: [],
      disabled: [],
      closures: {},
    }),
    loadToDraw: async () => ({
      saved: worldRows([...kept.values()]),
      settings: host.settings,
      plugins: [],
      failed: [],
      disabled: [],
      closures: {},
    }),
    observe: async () => ({ ok: true }), // ホストがいないので、断る物もいない
    reportWarnings: () => {}, // ホストがいないので、知らせる先が無い（warning は画面の中で見る）
    reportAIEditTicket: () => {}, // ホストがいないので、AI もいない
    closeEvents: () => {}, // 知らせのつながりが無い
    disableScreenPlugins: async () => ({ state: "disabled" }), // 追加プラグインを持たないので、無効にする物も無い
    purgeUnreadable: async () => NOT_INSIDE, // 読めない物のフォルダを持たないので、消す物も無い
    movedIfOff: async () => ({ moved: [], stops: [] }), // 追加プラグインを持たないので、移る物も止まる物も無い
    uninstallPlugin: async id => ({ state: "refused", reason: `no plugin "${id}"` }), // 追加プラグインを持たないので、アンインストールする物も無い
    ifUninstalled: async () => ({ moved: [], stops: [], annotations: 0 }), // 追加プラグインを持たないので、変わる物も無い
    stagePlugin: async () => ({ state: "refused" }), // 保管庫フォルダを持たないので、インストールできない
    installStaged: async staged => ({ state: "refused", reason: `nothing read as "${staged}"` }),
    unstagePlugin: async () => {},
    pageUsers: async () => ({ users: {}, sure: true }), // 使っている所は引かない（引くのは常駐のエンジン）
    assetPages: async () => [], // 窓が全部のページを中身ごと持つので、窓の表から探す（引くのは常駐のエンジン）
    checkUpdate: async () => {}, // 常駐を持たないので、確かめる物も無い
    askHosts: async () => {}, // 常駐を持たないので、ほかのホストも無い
    browserCode: async () => ({ code: "000000", expiry: new Date(0).toISOString() }), // 常駐を持たないので、ほかのマシンのブラウザも無い
    browsersInUse: async () => [],
    revokeBrowser: async () => false,
    openUsualBrowser: async () => {}, // 内蔵ブラウザの窓ではない
    runUpdate: async () => false, // 常駐を持たないので、上げる版も無い
    updateLog: async () => "",
    backups: async () => fail("E443"), // 常駐を持たないので、バックアップも無い
    takeBackup: async () => fail("E443"),
    configureBackups: async () => fail("E443"),
    restoreBackup: async () => fail("E443"),
    developerLog: async () => fail("E464"), // 常駐を持たないので、実行ログも無い
    clearDeveloperLog: async () => fail("E464"),
    watchDeveloperLog: () => () => {},
    exportArchive: async () => fail("E446", { status: "no server" }), // 常駐を持たないので、アーカイブも無い
    previewArchive: async () => fail("E447", { status: "no server" }),
    importArchive: async () => fail("E448", { status: "no server" }),
    deniedCall: async () => undefined,
    dismissDenial: async () => {},
    permissionCall: async () => undefined, // 常駐を持たないので、許可の問いも無い
    answerPermission: async () => {},
    answerMessage: async () => {}, // 常駐を持たないので、承認待ちの AI 間メッセージも無い
    visible: () => true,
    role: () => "user",
    search: async q => searchIn(connected, q),
    // アセットのメモリ版: 置いた順の番号を 64 桁の 16 進にした id で持つ（中身は見分けず、大きさは 1×1）
    putAsset: async bytes => {
      assets.push(bytes)
      return { ok: true, asset: assets.length.toString(16).padStart(64, "0"), mime: bytes.type, width: 1, height: 1 }
    },
    packCarryFile: async () => ({ ok: false, reason: "no-entry" }), // 常駐を持たないので、まとめられない
    assetUrl: id => `memory:${id}`,
    pluginFileUrl,
    // ファイルを配らない（読むと E424）
    readPluginImage: async () => undefined,
    readPluginFile: pluginFileReader(pluginFileUrl, async () => new Response(null, { status: 404 })),
    assetType: async id => assets[Number.parseInt(id, 16) - 1]?.type || undefined,
    reload: () => {},
    connect: instance => {
      connected = instance
      const stop = persist(instance, {
        saveBook: book => {
          kept.set(book.id, book)
        },
        removeBook: id => {
          kept.delete(id)
        },
        saveSettings: next => {
          host.settings = next
        },
      })
      return () => {
        connected = undefined
        stop()
      }
    },
  }
  return host
}
