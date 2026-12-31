// 常駐とやり取りする JSON の形（zod）: 読み込みの答え・知らせごとの中身・API の答え

import { z } from "zod"
import type { AssetPut, CarryPacked } from "../core/assets"
import { BROKEN, MOVED_CODES } from "../core/folders"
import { NOT_INSIDE } from "../core/library-settle"
import type { PageUsers } from "../core/page-users"
import type { LiveWake } from "../core/settings"
import { WARNINGS, type WarningCode } from "../core/warnings"
import type {
  ArchivePreviewAnswer,
  ArchiveProgress,
  BackupConfigured,
  BackupList,
  BackupRestoring,
  BrowserCode,
  BrowserListed,
  DeniedCall,
  DeveloperLog,
  EnabledPlugin,
  HostPeers,
  HostStatus,
  ImportArchiveAnswer,
  PendingMessage,
  PermissionAsk,
  PermissionCall,
  PluginProblems,
  ToolDenial,
  UpdateStatus,
} from "../store/host-state"
import { type Build, NOT_RECORDED, type RecordedCall } from "../store/state"

// 参加者の様子の、起こす知らせの通り道（core/settings.ts の WAKE_REACH のうち none でない物。none は省いて送る）
const LIVE_WAKE = z.enum(["reaches", "lost", "ended"] satisfies LiveWake[])

const SHOW_AT = { stage: z.string().optional(), split: z.boolean().optional() }
export const ShowSchema = z.discriminatedUnion("to", [
  z.object({
    to: z.literal("book"),
    book: z.string(),
    page: z.string().optional(),
    mode: z.enum(["edit", "print-preview"]).optional(),
    binder: z.string().optional(), // 印刷プレビューの印刷範囲にする、ブックの中のバインダ
    ...SHOW_AT,
  }),
  z.object({ to: z.literal("page"), page: z.string(), ...SHOW_AT }),
  z.object({ to: z.literal("binder"), binder: z.string(), page: z.string().optional(), ...SHOW_AT }),
])

// POST api/screen-plugins/disable の答え
export const SCREEN_PLUGINS_DISABLED = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), id: z.string(), reason: z.string() }),
])

// POST api/screen-plugins/uninstall の答え（断られたら、作り手向けの理由の文）
export const UNINSTALL_ANSWER = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), reason: z.string() }),
])

export const PURGE_ANSWER = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), reason: z.literal(NOT_INSIDE) }),
])
// ページを使っている所の答え（POST /api/page-users）
export const PAGE_USERS_ANSWER = z.object({
  users: z.record(z.string(), z.array(z.string())),
  sure: z.boolean(),
}) satisfies z.ZodType<PageUsers>

// 無効にしたら読めない物のフォルダへ移る物の並び（移す順）
const MOVED_UNITS = z.array(
  z.object({
    id: z.string(),
    kind: z.enum(["page", "binder", "book", "folder"]),
    holder: z.string(),
    code: z.enum(MOVED_CODES),
    type: z.string().optional(),
  }),
)

export const MOVED_IF_OFF_ANSWER = z.union([
  z.object({
    ok: z.literal(true),
    moved: MOVED_UNITS,
    stops: z.array(z.string()).optional(), // 依存先が足りなくなって止まる物（古い常駐は送らない）
  }),
  z.object({ ok: z.literal(false), reason: z.literal(BROKEN), stops: z.array(z.string()).optional() }),
])

// 依存先が動かない元 1 つ（常駐の plugin.Cause）
const UNMET_CAUSE = z.object({
  plugin: z.string(),
  kind: z.enum(["missing", "off", "version", "cycle"]),
  dependency: z.string().optional(),
  range: z.string().optional(),
  version: z.string().optional(),
})

// 足りない依存先 1 つ（常駐の plugin.Unmet）
const UNMET = UNMET_CAUSE.omit({ plugin: true }).extend({
  causes: z.array(UNMET_CAUSE).optional(), // 依存先も依存先が足りないときだけ
})

// インストール元（常駐の plugin.Origin）
const INSTALL_ORIGIN = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("path"), path: z.string() }),
  z.object({ kind: z.literal("npm"), registry: z.string(), name: z.string() }),
  z.object({ kind: z.literal("url"), url: z.string() }),
  z.object({ kind: z.literal("upload") }),
  z.object({ kind: z.literal("bundled") }),
])

// POST api/screen-plugins/stage-source・stage-zip の答え（読めたら名乗り・版の比べ・インストール元と、入れると無効に戻るので移る物・止まる物）
export const STAGE_ANSWER = z.union([
  z.object({
    ok: z.literal(true),
    plugin: z.object({
      staged: z.string(),
      id: z.string(),
      title: z.string(),
      version: z.string(),
      description: z.string().optional(),
      installed: z.string().optional(),
      change: z.enum(["first", "newer", "same", "older"]),
      origin: INSTALL_ORIGIN,
      installedOrigin: INSTALL_ORIGIN.optional(),
      sameOrigin: z.boolean(),
      keepsOn: z.boolean(),
      unmet: z.array(UNMET),
      moved: MOVED_UNITS,
      stops: z.array(z.string()),
      broken: z.boolean(),
    }),
  }),
  z.object({ ok: z.literal(false), reason: z.enum(["not-found", "too-large", "api-version", "refused"]) }),
])

// POST api/screen-plugins/if-uninstalled の答え（if-off の答えと、消えるアノテーションの数）
export const IF_UNINSTALLED_ANSWER = z.intersection(MOVED_IF_OFF_ANSWER, z.object({ annotations: z.number().int() }))

export const NoticeSchema = z.object({
  moved: z.array(z.object({ code: z.enum(MOVED_CODES), type: z.string().optional(), count: z.number().int() })),
  returned: z.number().int(),
  migrated: z
    .array(z.object({ plugin: z.string(), pages: z.number().int().optional(), records: z.number().int().optional() }))
    .optional(),
})
// 読めない物のフォルダへ移る物の並び moved の、無い type の鍵を外した物
export const movedOf = <M extends { type?: string | undefined }>(moved: readonly M[]) =>
  moved.map(({ type, ...m }) => (type === undefined ? m : { ...m, type }))
// 読み直す前の窓が運んだ、まだ確かめられていなかったアクションバルク（送った順。中身は常駐が確かめる）と、それを書いた窓が開いたときの常駐のデータの形と、データを入れ替えた印
export const UnconfirmedSchema = z.object({
  dataVersion: z.number().int(),
  restored: z.string().optional(),
  bulks: z.array(
    z.object({
      key: z.string().min(1),
      done: z.array(z.looseObject({ action: z.string() })).min(1),
      input: z.string().optional(),
    }),
  ),
})
export const PluginsSchema = z.object({
  moved: NoticeSchema.shape.moved.optional(),
  returned: z.number().int().optional(),
  migrated: NoticeSchema.shape.migrated,
  by: z.string().optional(),
})

// 画像のバイト列を置いた答え（常駐の assets.go の importAsset）
export const ASSET_PUT = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), asset: z.string(), mime: z.string(), width: z.number(), height: z.number() }),
  z.object({ ok: z.literal(false), reason: z.enum(["too-large", "not-image"]) }),
]) satisfies z.ZodType<AssetPut>

// 書庫の物を運搬ファイルにまとめた答え（常駐の carry_pack.go の packCarryFile。札の形は base の郵便が確かめる）
export const CARRY_PACKED = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), attachment: z.unknown() }),
  z.object({ ok: z.literal(false), reason: z.enum(["no-entry", "type", "broken", "unsure", "too-large"]) }),
]) satisfies z.ZodType<CarryPacked>

// 有効のプラグイン 1 つ（id と版）。GET api/data の enabledPlugins と、ペアリングしたホストの enabledPlugins
const EnabledPluginSchema = z.object({ id: z.string(), version: z.string() }) satisfies z.ZodType<EnabledPlugin>

// 新しい版の確かめの結果（常駐の update.go の UpdateStatus）
export const UpdateStatusSchema = z.object({
  state: z.enum(["unchecked", "current", "newer", "dev"]),
  version: z.string(),
  latest: z.string().optional(),
  checkedAt: z.string().optional(),
  run: z.enum(["ready", "running", "failed"]).optional(),
  hooksStopped: z.array(z.string()).optional(), // 古い常駐は送らない
}) satisfies z.ZodType<UpdateStatus>
const WSL_PROXY_STATES = z.enum([
  "starting",
  "not-listening",
  "running",
  "unavailable",
  "update-windows",
  "update-this",
  "port-in-use",
  "listen",
  "stopped",
])
export const HostStatusSchema = z.object({
  hostId: z.string(),
  name: z.string(),
  osHostName: z.string(),
  open: z.boolean(),
  port: z.number().int().optional(),
  addrs: z.array(z.string()).optional(),
  wsl: z.boolean().optional(),
  failed: z.enum(["port-in-use", "listen"]).optional(),
  wslProxy: WSL_PROXY_STATES.optional(),
  wslProxyAddrs: z.array(z.string()).optional(),
  firewall: z.enum(["allowed", "absent", "ineffective"]).optional(),
  macFirewall: z.enum(["blocked", "block-all"]).optional(),
  connect: z.boolean().optional(),
  screen: z
    .object({
      open: z.boolean(),
      port: z.number().int().optional(),
      addrs: z.array(z.string()).optional(),
      failed: z.enum(["port-in-use", "listen"]).optional(),
      firewall: z.enum(["allowed", "absent", "ineffective"]).optional(),
      wslProxy: WSL_PROXY_STATES.optional(),
    })
    .optional(),
}) satisfies z.ZodType<HostStatus>
// 画面コード（常駐の browserCodeAPI）
export const BrowserCodeSchema = z.object({ code: z.string(), expiry: z.string() }) satisfies z.ZodType<BrowserCode>
// 画面 cookie を持つブラウザの一覧（常駐の browsersAPI）
export const BrowsersInUseSchema = z.object({
  browsers: z.array(
    z.object({
      id: z.string(),
      browser: z.string().optional(),
      os: z.string().optional(),
      from: z.string().optional(),
      used: z.string(),
      current: z
        .boolean()
        .optional()
        .transform(v => v === true),
    }) satisfies z.ZodType<BrowserListed, unknown>,
  ),
})
// 取り消し・画面コードを打った答え（常駐の revokeBrowserAPI・giveCookieByBrowserCode）
export const OkSchema = z.object({ ok: z.boolean() })
export const HostPeersSchema = z.object({
  paired: z.array(
    z.object({
      hostId: z.string(),
      label: z.string(),
      userLabel: z.string(),
      state: z.enum(["connected", "unreachable", "key-mismatch", "update-this", "update-that"]),
      workrooms: z
        .array(
          z.object({
            name: z.string(),
            activity: z.enum(["working", "idle", "unknown"]),
            alive: z.enum(["alive", "lapsed", "unknown"]).catch("unknown"), // 古い版の相手は送らない
          }),
        )
        .optional(),
      addr: z.string().optional(),
      reverseOnly: z.boolean().optional(),
      name: z.string().optional(),
      userName: z.string().optional(),
      avatar: z.string().optional(), // 相手のアバターのアセットの id（ペアリングしたホストのレコードが持つ物。無ければ送らない）
      screenPort: z.number().optional(), // 相手の画面のポート（名乗らない古い版の相手は送らない）
      os: z.enum(["windows", "wsl", "darwin", "linux"]).optional().catch(undefined), // 相手の動いている OS（知らない値は無し）
      acceptsPluginMessages: z.boolean().optional(),
      enabledPlugins: z.array(EnabledPluginSchema).optional(),
      // そのホストへの未配達のメッセージ（送った順。無ければ送らない）
      heldMessages: z
        .array(z.object({ id: z.string(), from: z.string(), to: z.string(), gist: z.string(), sentAt: z.string() }))
        .optional(),
      // 未配達のメッセージが最後に届かなかった理由（no-window・unreachable・no-answer）と、no-window のときの相手の画面の URL（まだ運んでいなければ送らない）
      heldWhy: z.object({ reason: z.string(), screen: z.string().optional() }).optional(),
    }),
  ),
  found: z.array(
    z.object({ hostId: z.string(), name: z.string(), userName: z.string(), label: z.string(), addr: z.string() }),
  ),
  requests: z.array(z.object({ request: z.string(), label: z.string() })),
  pairing: z
    .object({
      phase: z.enum([
        "asking",
        "waiting",
        "accepted",
        "declined",
        "timed-out",
        "unreachable",
        "refused",
        "key-mismatch",
      ]),
      addr: z.string(),
      hostId: z.string().optional(),
      name: z.string().optional(),
      userName: z.string().optional(),
      label: z.string().optional(),
      code: z.string().optional(),
      reason: z.string().optional(),
    })
    .optional(),
}) satisfies z.ZodType<HostPeers>
// 参加者の会話の今のコンテキストの量と、AI の側の上限（どちらもトークン。分からなければ常駐が省く）
const CONTEXT_USE = z.object({ used: z.number(), aiScale: z.number().positive() })

// 参加者 1 人の様子（store の ParticipantLive。/api/data の participantLive の値と、participant-live の知らせの中身）。どれも、無い・偽なら持たない
export const ParticipantLiveFieldsSchema = z.object({
  model: z.string().optional(),
  effort: z.string().optional(),
  branch: z.string().optional(),
  repository: z.enum(["found", "none"]).optional(),
  wake: LIVE_WAKE.optional(),
  contextUse: CONTEXT_USE.optional(),
  refreshModes: z.array(z.string()).optional(),
  pendingUpdate: z.literal("restart").optional(),
  stalled: z.literal(true).optional(),
  waitingWakes: z.number().int().positive().optional(),
  askingPermission: z.literal(true).optional(),
  workingUnreached: z.literal(true).optional(),
})
// AI の呼び出し 1 回（store の RecordedCall）と、recorded-call の知らせ（record は役 recorded-calls のレコードの id。call が無ければ、そのレコードが無くなった）
export const RecordedCallFieldsSchema = z
  .object({
    seq: z.number().int(),
    time: z.string(),
    tool: z.string(),
    read: z.string().optional(),
    actions: z.array(z.object({ action: z.string() })).optional(),
    outcome: z.enum(["ok", "refused", "failed"]),
    reason: z.string().optional(),
    detail: z.string().optional(),
    at: z.number().int().optional(),
  })
  .transform(
    (c): RecordedCall => ({
      ...c,
      read: c.read ?? NOT_RECORDED,
      actions: (c.actions ?? []).map(a => a.action),
      reason: c.reason ?? NOT_RECORDED,
      detail: c.detail ?? NOT_RECORDED,
      at: c.at ?? NOT_RECORDED,
    }),
  )
// どこかの窓が進めているレコードの id の知らせ
export const TendedRecordsSchema = z.object({ records: z.array(z.string()) })
export const RecordedCallSchema = z.object({ record: z.string(), call: RecordedCallFieldsSchema.optional() })
// 常駐が知らせる warning 1 つ（core/warnings.ts の Warning。番号は表に在る物だけ）
const WarningSchema = z.object({
  code: z.enum(Object.keys(WARNINGS) as [WarningCode, ...WarningCode[]]),
  plugin: z.string(),
  params: z.record(z.string(), z.string()),
})
export const DataSchema = z.object({
  pages: z.array(z.object({ id: z.string(), page: z.unknown(), version: z.number().int() })),
  folders: z.array(z.object({ id: z.string(), folder: z.unknown(), version: z.number().int() })),
  settings: z.unknown(),
  annotations: z.record(z.string(), z.unknown()).optional(),
  recordAnnotations: z.unknown().optional(), // アノテーションの有るレコードの全部（[{subject, id, annotations}]。ビジターの窓には、見せる種類のレコードの見せる種類の物だけ）
  // アノテーションの有るブック・ブックの外のバインダの全部（id → 並び。ビジターの窓には、見せるブックの見せる種類の物だけ）
  bookAnnotations: z.record(z.string(), z.unknown()).optional(),
  records: z.unknown().optional(),
  counters: z.unknown().optional(),
  plugins: z
    .array(
      z.object({
        id: z.string(),
        version: z.string(),
        title: z.string(),
        description: z.string().optional(),
        ui: z.string().optional(), // 無効の物には無い
        css: z.string().optional(),
        disabled: z.boolean().optional(),
        origin: INSTALL_ORIGIN.optional(), // インストール元（保管庫フォルダに入れた物で、記録のある物だけ。古い常駐は送らない）
      }),
    )
    .optional(),
  enabledPlugins: z.array(EnabledPluginSchema).optional(),
  // 同梱プラグインと、入っている物と比べた様子（常駐の plugin_bundled.go。無ければ送らない）
  bundledPlugins: z
    .array(
      z.object({
        id: z.string(),
        version: z.string(),
        title: z.string(),
        description: z.string().optional(),
        state: z.enum(["absent", "newer", "installed", "elsewhere"]),
      }),
    )
    .optional(),
  // 見た目を確かめる追加プラグインごとの依存先（常駐の plugin.Closures）。古い常駐は送らない
  pluginClosures: z.record(z.string(), z.array(z.string())).optional(),
  unreadableBooks: z.array(WarningSchema).optional(),
  migrated: NoticeSchema.shape.migrated, // 起動したときに版を移し替えたページの数（最初に読んだ窓にだけ来る）
  // 設定画面の追加プラグインの行に出す問題（常駐の plugin_problems.go）。古い常駐は送らない
  pluginProblems: z
    .object({
      dropped: z.array(z.object({ id: z.string().optional(), folder: z.string(), uninstall: z.string().optional() })),
      owners: z.record(z.string(), z.array(z.string())),
      warned: z.array(z.string()),
      // 依存先が足りないプラグインごとの、足りない依存先（常駐の plugin.Unmet）。古い常駐は送らない
      unmet: z.record(z.string(), z.array(UNMET)).optional(),
      failed: z.record(z.string(), z.string()).optional(),
      timedOut: z.record(z.string(), z.enum(["assembly", "data"])).optional(),
    })
    .optional() satisfies z.ZodType<PluginProblems | undefined>,
  participantCalls: z.record(z.string(), z.string()).optional(),
  participantReady: z.array(z.string()).optional(),
  update: UpdateStatusSchema.optional(),
  host: HostStatusSchema.optional(),
  // 部品を配る AI のプログラム（常駐の ai_programs.go）。古い常駐は送らない
  aiPrograms: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        command: z.string(),
        asksHookTrust: z.boolean(),
        tips: z.array(z.string()).optional(), // 知らない名前は、画面が出さない
        open: z.string().optional(),
        trustTip: z.string().optional(), // 知らない名前は、画面が出さない
      }),
    )
    .optional(),
  hostPeers: HostPeersSchema.optional(),
  participantLive: z.record(z.string(), ParticipantLiveFieldsSchema).optional(),
  recordedCalls: z.record(z.string(), z.array(RecordedCallFieldsSchema)).optional(), // 古い常駐は送らない
  tendedRecords: z.array(z.string()).optional(), // 古い常駐は送らない
})
// build は常駐の版とデータの形の番号（移し替えの数）と、データを入れ替えた印（入れ替えたことが無ければ無い）。build の無い hello もある
const BuildSchema = z.object({
  version: z.string(),
  dataVersion: z.number().int(),
  web: z.string().optional(),
  restored: z.string().optional(),
}) satisfies z.ZodType<Build>
// role は画面 cookie の役（無ければ利用者。cookie を使わない口から開いた窓）
export const HelloSchema = z.object({
  client: z.string(),
  role: z.enum(["user", "visitor"]).optional(),
  build: BuildSchema.optional(),
})
// タブの鍵の様子（内蔵ブラウザの窓にだけ来る。常駐の pane.go の paneState）
export const PaneStateSchema = z.object({
  live: z.boolean(),
  input: z.string().optional(),
  running: z.boolean().optional(),
  types: z.boolean().optional(),
})
const Mark = { client: z.string().optional(), seq: z.number().int().optional() }
// 変わったページ・フォルダ 1 つ（消したなら removed が true で、中身と版は無い）
const rowSchema = <K extends "page" | "folder">(field: K) =>
  z.object({ id: z.string(), version: z.number().int().optional(), removed: z.literal(true).optional() }).extend({
    [field]: z.unknown().optional(),
  } as Record<K, z.ZodOptional<z.ZodUnknown>>)
// 1 回の perform（アクションバルク）が変えた物の全部: ページとフォルダ（books は、それらを持つブックの id）と、変わったときだけ設定・アノテーション（ページの id → 並び）・
// レコードと進めた番号（window は最後にフォーカスされた窓）。actions は行ったアクションの id の並び、library は、書庫の履歴に入るアクションが変えたページとフォルダごとの前と後（無い側は none）
// ページ・フォルダ 1 つの、前と後（置き場所の形のまま。無い側は none）
const RowSides = z.object({ before: z.unknown(), after: z.unknown() })
const LibrarySides = z.object({ pages: z.record(z.string(), RowSides), folders: z.record(z.string(), RowSides) })
// POST /api/hold の答え: 名乗ったステージエントリの中の全部のページと、名乗ったうちの在るレコード（中身ごと）
// （ステージエントリを省いた名乗りなら、pages は無い）
export const HOLD_ANSWER = z.object({
  pages: z.array(z.object({ id: z.string(), page: z.unknown(), version: z.number().int() })).optional(),
  records: z.array(z.object({ subject: z.string(), id: z.string(), record: z.unknown(), version: z.number().int() })),
})
// POST /api/asset-pages の答え: アセットを指すページの id
export const ASSET_PAGES_ANSWER = z.object({ pages: z.array(z.string()) })
export const ChangedSchema = z.object({
  pages: z.array(rowSchema("page")),
  folders: z.array(rowSchema("folder")),
  books: z.array(z.string()),
  library: LibrarySides.optional(),
  actionRows: LibrarySides.optional(),
  by: z.enum(["ai", "window", "host"]).optional(),
  act: z.string().optional(),
  actions: z.array(z.string()).optional(),
  settings: z.unknown().optional(),
  annotations: z.record(z.string(), z.unknown()).optional(),
  recordAnnotations: z.unknown().optional(), // アノテーションが変わったレコードの新しい並び（[{subject, id, annotations}]）
  bookAnnotations: z.record(z.string(), z.unknown()).optional(), // アノテーションが変わったブック・ブックの外のバインダの id → 新しい並び（空なら全部無くなった）
  // version は、消えたレコードなら 0
  records: z
    .array(z.object({ subject: z.string(), id: z.string(), record: z.unknown(), version: z.number().int() }))
    .optional(),
  counters: z.record(z.string(), z.record(z.string(), z.number())).nullish(),
  window: z.string().optional(),
  unreadableBooks: z.array(WarningSchema).optional(),
  results: z.array(z.unknown()).optional(),
  ...Mark,
})
// 自分のアクションバルクを常駐が行い終えた: 行えたならアクションごとの結果と書庫の前と後（changed と同じ）、断ったなら断りの種類と止めた認可ステップ
export const AckSchema = z.object({
  seq: z.number().int(),
  ok: z.boolean(),
  reason: z.string(),
  results: z.array(z.unknown()).optional(),
  library: LibrarySides.optional(),
  kind: z.string().optional(),
  message: z.string().optional(),
  permission: z.string().optional(),
})
export const ParticipantCallSchema = z.object({ participant: z.string(), at: z.string() })
export const ParticipantReadySchema = z.object({ participant: z.string() })
export const ParticipantLiveSchema = ParticipantLiveFieldsSchema.extend({ participant: z.string() })
export const AnnotationsSchema = z.object({ page: z.string(), annotations: z.unknown() })
// record-annotations の知らせ: Perform の外でアノテーションが変わったレコードの新しい並び
export const RecordAnnotationsSchema = z.object({ recordAnnotations: z.unknown() })
// book-annotations の知らせ: Perform の外でアノテーションが変わったブック・ブックの外のバインダの id → 新しい並び
export const BookAnnotationsSchema = z.object({ bookAnnotations: z.record(z.string(), z.unknown()) })
// 版を上げる頼みの答え（ok が偽なら、上げられないか、もう上げている）と、最後に版を上げたときの出力
export const RUN_UPDATE_ANSWER = z.object({ ok: z.boolean() })
// 実行ログ（常駐の developer_log.go）
export const DeveloperLogSchema = z.object({
  on: z.boolean(),
  epoch: z.number(),
  calls: z.array(
    z.object({
      seq: z.number().int(),
      time: z.string(),
      tool: z.string(),
      read: z.string().optional(),
      actions: z.array(z.object({ action: z.string(), on: z.record(z.string(), z.unknown()).optional() })).default([]),
      outcome: z.enum(["ok", "refused", "failed"]),
      reason: z.string().optional(),
      detail: z.string().optional(),
      at: z.number().int().optional(),
      workroom: z.string().optional(),
      permission: z.string().optional(),
      args: z.string().optional(),
      argsCut: z.boolean().optional(),
    }),
  ),
  warnings: z.array(z.object({ code: z.string(), plugin: z.string(), text: z.string() })),
}) satisfies z.ZodType<DeveloperLog>
// バックアップの一覧と設定（常駐の backup.go の BackupList）、設定を変えた答え、リストアを頼んだ答え
export const BackupListSchema = z.object({
  database: z.string(),
  daily: z.enum(["on", "off"]),
  keep: z.number().int(),
  dir: z.string(),
  defaultDir: z.string(),
  entries: z.array(
    z.object({ name: z.string(), kind: z.string(), at: z.string(), size: z.number(), newer: z.boolean() }),
  ),
  restoreFailed: z.boolean(),
}) satisfies z.ZodType<BackupList>
const COUNTS = z.record(z.string(), z.number())
export const ARCHIVE_PREVIEW_ANSWER = z.union([
  z.object({
    ok: z.literal(true),
    preview: z.object({
      root: z.object({ subject: z.string(), id: z.string() }),
      record: z.unknown(),
      replaces: z.boolean(),
      counts: COUNTS,
      nowCounts: COUNTS,
      books: z.number(),
      pages: z.number(),
      assets: z.number(),
      misfits: z.array(z.object({ kind: z.string(), count: z.number() })),
      missingPlugins: z.array(z.string()),
      collisions: z.number(),
      conflicts: z.array(z.string()),
      importable: z.boolean(),
      beingEdited: z.literal(true).optional(),
      leftOutImages: z.object({ count: z.number(), places: z.array(z.string()) }).optional(),
    }),
  }),
  z.object({ ok: z.literal(false), reason: z.enum(["not-archive", "newer"]) }),
]) satisfies z.ZodType<ArchivePreviewAnswer>
export const IMPORT_ARCHIVE_ANSWER = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(["not-archive", "newer", "not-importable", "being-edited", "cancelled"]),
  }),
]) satisfies z.ZodType<ImportArchiveAnswer>
export const CANCEL_ARCHIVE_ANSWER = z.object({ stopped: z.boolean() }) // stopped は、インポートが何も変えずに終わると決まったか
export const EXPORT_ARCHIVE_ANSWER = z.object({ ok: z.literal(true) })
export const ARCHIVE_PROGRESS = z.object({
  step: z.enum(["reading", "checking", "writing", "exporting"]),
  percent: z.number(),
}) satisfies z.ZodType<ArchiveProgress>
export const BACKUP_CONFIGURED = z.union([
  z.object({ ok: z.literal(true), backups: BackupListSchema }),
  z.object({ ok: z.literal(false), reason: z.literal("not-writable") }),
]) satisfies z.ZodType<BackupConfigured>
export const BACKUP_RESTORING = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), reason: z.enum(["unknown", "newer"]) }),
]) satisfies z.ZodType<BackupRestoring>
export const UPDATE_LOG_ANSWER = z.object({ log: z.string() })

// 承認待ちの AI 間メッセージ（常駐だけが持つ。知らせ pending-messages の中身は、その並び）。
// 承認待ちは、ほかのホストから届いた物だけ（senderHost は送り手のホスト id、senderHostName はそのホストエイリアス）
export const PENDING_MESSAGES = z.array(
  z.object({
    id: z.string(),
    receiver: z.string(),
    senderRoom: z.string(),
    senderHost: z.string(),
    senderHostName: z.string(),
    body: z.string(),
    at: z.string(),
  }),
) satisfies z.ZodType<readonly PendingMessage[]>
// 画面で答えられる許可の問い（知らせ permission-asks の中身は、その並び）と、その中身の答え（もう答えを待っていなければ ok が false）
export const PERMISSION_ASKS = z.array(
  z.object({ id: z.string(), participant: z.string(), at: z.string() }),
) satisfies z.ZodType<readonly PermissionAsk[]>
const PERMISSION_CALL = z.object({
  kind: z.enum(["command", "edit", "tool"]),
  name: z.string().optional(),
  reason: z.string().optional(),
  text: z.string(),
  extra: z.string().optional(),
  subagent: z.boolean().optional(),
}) satisfies z.ZodType<PermissionCall>
export const PERMISSION_CALL_ANSWER = z.object({ ok: z.boolean(), call: PERMISSION_CALL.optional() })
// 自動の判定に断られて止まっている AI の断り（知らせ tool-denials の中身は、その並び）と、その中身の答え（もう止まっていなければ ok が false で、call が無い）
export const TOOL_DENIALS = z.array(
  z.object({ id: z.string(), participant: z.string(), at: z.string() }),
) satisfies z.ZodType<readonly ToolDenial[]>
export const DENIED_CALL_ANSWER = z.union([
  z.object({ ok: z.literal(true), call: PERMISSION_CALL, why: z.string().optional() }) satisfies z.ZodType<DeniedCall>,
  z.object({ ok: z.literal(false) }),
])
// 承認・キャンセルの答え（not-pending なら ok が false。画面はどちらでも閉じる）
export const MESSAGE_ANSWER = z.object({ ok: z.boolean(), reason: z.string().optional() })
