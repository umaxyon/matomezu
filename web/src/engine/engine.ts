// 常駐（Go）の中で動くアクションの入口: ビルトインプラグインで機能台帳を組み、JSON で受けた状態（ブックと設定）にアクションを行い、変わったものを JSON で返す。
// 常駐は、これをまとめたファイル（internal/engine/engine.js。bun run build:engine）を埋め込み、goja で動かす。
// 追加プラグインは、常駐が変換した JS を同じ goja で動かして受け取り、matomezuUse でビルトインプラグインに足して組み直す。
// 追加プラグインが借りる実物（plugin-modules）は、読み込んだときに globalThis.__matomezuModules に置く（変換した JS はここから取り出す）
// 画面と同じ performIn を使うので、画面で先に行ったアクションを常駐で行い直すと同じ結果になる（振る id は ids で受ける）
// 計算は同じフォルダの役割ごとのファイルにあり、ここは台帳アセンブルの結果（assembled）を渡して呼ぶ。常駐が呼ぶ口（globalThis に置く matomezu で始まる関数）は、全部ここに置く

import { talkActions } from "../core/annotation"
import { assetsInUse, pagesUsingAsset } from "../core/assets"
import type { CoreCatalog } from "../core/core-catalog"
import { enumValuesOf } from "../core/enum"
import { causedText, matomezuError, problem } from "../core/errors"
import { type PageRow, pageMetaRowOf } from "../core/folders"
import { hostActions, unattendedReceivers } from "../core/hosts"
import { splitId } from "../core/names"
import { pageUsersOf } from "../core/page-users"
import { ACCEPT_ARG_NAMES, endActions, JOIN_ARG_NAMES, joinActions } from "../core/participant"
import { checkRecords, matchPageCopies, matchRecordVersions, restoreRecords } from "../core/records"
import {
  aiSettings,
  avatarOf,
  connectHostsOn,
  developerLogOn,
  disabledPluginsOf,
  hostNameOf,
  isParticipantAlive,
  langOf,
  lanScreenOn,
  listedWorkroomsOf,
  participantLapsesAt,
  restoreSettings,
  type Settings,
  settingsWithMappingChangesCleared,
  settingsWithPluginsOff,
  updateCheckOn,
  userNameOf,
  userSetting,
  visitorSettings,
  WAKE_REACH,
} from "../core/settings"
import { warningLine } from "../core/warnings"
import { MODULES } from "../plugin-modules"
import { uiExports } from "../plugin-modules/exports" with { type: "macro" }
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../plugins"
import { proposableSettings } from "../plugins/base"
import { assemble, type Plugin, warningsOf, withoutParts } from "../store/plugin"
import { aiCatalog } from "./ai-catalog"
import {
  backgroundIdsForAi,
  binderBackgroundForAi,
  itemForAi,
  type PagePart,
  pageForAi,
  pageLookForAi,
  pageOutlineForAi,
  placedForAi,
} from "./ai-page"
import {
  aiAnnotationsOf,
  aiBookAnnotationsOf,
  aiBriefsOf,
  aiRecordAnnotationsOf,
  annotationsWithout,
  checkAnnotationLines,
  sentToRooms,
  unexpiredOf,
} from "./annotations"
import {
  archiveBooksUsingOf,
  archiveImportOf,
  archivePreviewOf,
  archiveScopeOf,
  archiveStagedBooksOf,
  archiveStagedPagesOf,
  archiveStagedRecordsOf,
  archiveStagedScopeOf,
} from "./archive"
import { packedForMailLine } from "./carry"
import { type Input, perform } from "./host-perform"
import { actionIdPathsOf } from "./id-refs"
import {
  catalogRowsOf,
  checkBookLines,
  checkLibraryLine,
  checkOutsidePageLines,
  movedIfOffOf,
  purgedRowsOf,
  settleFailedLine,
  settleLibraryOf,
  systemFoldersOf,
  warnedPluginsOf,
} from "./library"
import {
  actionNeedsOf,
  aiFullsOf,
  aiRecordsOf,
  aiRowsOf,
  keysOf,
  kindsOf,
  parentsOf,
  recordBooksOf,
  searchTextsOf,
  subjectRolesOf,
} from "./records"
import { joinedText, leftTitle, openChoice, userLangIn, windowWarningLines } from "./texts"
import { visitorHiddenOf, visitorNotesOf } from "./visitor"
import {
  handoffDue,
  isChosenAdminWorkroom,
  joinedBriefing,
  myWorkdesk,
  noticeInstructions,
  waitNudges,
  workroomActivities,
  workroomGoOnNudge,
  workroomMergeNudge,
  workroomShowRefusal,
  workroomStall,
  workroomWorkKey,
  workTitle,
  worktreeNudge,
} from "./workrooms"

;(globalThis as { __matomezuModules?: unknown }).__matomezuModules = MODULES

// ビルトインプラグインだけで組んだ物（組むのは重いので 1 度だけ。use が有効の設定の項目を読むのにも、追加プラグインが無いときの組にも使う）
const builtinAssembled = assemble(BUILTIN, [], BUILTIN_CONTROL_CENTER)
let assembled = builtinAssembled
// builtinAssembled の MCP 公開ツールの actions が返す物（追加プラグインが無いときに使い回す。作るのは要るときに 1 度）
let builtinAi: ReturnType<typeof aiCatalog> | undefined

// 追加プラグインを足して組み直す。新しい組で MCP 公開ツールの actions が返す物まで作り終えてから入れ替える（途中で投げれば、前の組のまま）。
// 返すのは JSON: warnings は warning の 1 行ずつ（常駐がログに書く）、ai は新しい組の MCP 公開ツールの actions が返す物
// settings（利用者の設定の JSON）を渡すと、利用者が有効にしていない追加プラグインは、名乗りと文言だけで組む（無効のプラグイン。disabledPluginsOf）。渡さなければ、全部有効で組む。
// alsoOff（id の並びの JSON）は、それに加えて無効で組む物（常駐が決めた、依存先が足りない物）。
// closures（追加プラグインの id から依存先の id の並びへの JSON。常駐が決める）の物は、ビルトインプラグインと依存先だけで組めるかを先に確かめる（checkedClosures）。
// 常駐は、有効で組む物のうち、まだ確かめが通っていない物だけを渡す（無効の物は名乗りだけなので、確かめても必ず通る）。
// 返す disabled は、無効で組んだプラグインの id
function use(added: readonly Plugin[], settings?: string, alsoOff?: string, closures?: string): string {
  let used = added
  let disabled: string[] = []
  if (settings !== undefined) {
    // 有効の設定の項目はビルトインプラグインの物なので、ビルトインプラグインだけで組んだ台帳で読む（無効にする物の定義を入れて組むと、それが名指す依存先が無いときに組めない）
    const off = new Set(
      disabledPluginsOf(
        builtinAssembled.catalog.core,
        restoreSettings(JSON.parse(settings)),
        added.map(p => p.id),
      ),
    )
    for (const id of alsoOff === undefined ? [] : (JSON.parse(alsoOff) as string[])) off.add(id)
    disabled = added.map(p => p.id).filter(id => off.has(id))
    used = added.map(p => (off.has(p.id) ? withoutParts(p) : p))
  }
  const same =
    closures === undefined ? undefined : checkedClosures(added, JSON.parse(closures) as Record<string, string[]>, used)
  const next = used.length === 0 ? builtinAssembled : (same ?? assemble(BUILTIN, used, BUILTIN_CONTROL_CENTER))
  let ai: ReturnType<typeof aiCatalog>
  if (next !== builtinAssembled) ai = aiCatalog(next)
  else {
    builtinAi ??= aiCatalog(builtinAssembled)
    ai = builtinAi
  }
  assembled = next
  lastAdded = added
  return JSON.stringify({
    warnings: warningsOf(next.catalog).map(warningLine),
    ai,
    disabled,
    warned: warnedPluginsOf(next.catalog),
  })
}

// 追加プラグイン id ごとに、ビルトインプラグインと依存先 closures[id] だけで（どれも有効で）組む。組めなければ、依存先に書いていないほかの追加プラグインの
// 定義を名指しているので、E326 を投げる（組めない訳を添える。常駐は params の plugin で、組めない物を見分ける）。
// 返すのは、足す組 used とちょうど同じ並びを確かめたときの、その組んだ物（同じ物を組み直さないため。ほかの組んだ物は持ち続けない）
function checkedClosures(
  added: readonly Plugin[],
  closures: Record<string, string[]>,
  used: readonly Plugin[],
): ReturnType<typeof assemble> | undefined {
  let same: ReturnType<typeof assemble> | undefined
  const byId = new Map(added.map(p => [p.id, p]))
  for (const [id, deps] of Object.entries(closures)) {
    const self = byId.get(id)
    if (self === undefined) continue
    const plugins = [...deps.flatMap(d => byId.get(d) ?? []), self]
    try {
      const made = assemble(BUILTIN, plugins, BUILTIN_CONTROL_CENTER)
      if (plugins.length === used.length && plugins.every((p, i) => p === used[i])) same = made
    } catch (e) {
      const err = matomezuError(problem("E326", { plugin: id }))
      err.message = causedText(problem("E326", { plugin: id }), e) // 組めない訳を添える
      throw err
    }
  }
  return same
}

// 今足している追加プラグイン（組み直すときの元）
let lastAdded: readonly Plugin[] = []

// 設定 settings で、利用者が無効にした追加プラグインの id（ids（id の並びの JSON）のうち。渡さなければ今足している物のうち）。
// 常駐が、依存先が足りない物と合わせて、組むときに無効にする物を決めるのに使う
;(globalThis as { matomezuDisabledPlugins?: (settings: string, ids?: string) => string }).matomezuDisabledPlugins = (
  settings,
  ids,
) =>
  JSON.stringify([
    ...disabledPluginsOf(
      assembled.catalog.core,
      restoreSettings(JSON.parse(settings)),
      ids === undefined ? lastAdded.map(p => p.id) : (JSON.parse(ids) as string[]),
    ),
  ])

// 設定 settings で、追加プラグイン ids（id の並びの JSON）を無効に戻した設定（uninstalled ならUI マッピングの差分からも消す。変わらなければ null）。常駐が書く
;(
  globalThis as { matomezuSettingsWithPluginsOff?: (settings: string, ids: string, uninstalled: boolean) => string }
).matomezuSettingsWithPluginsOff = (settings, ids, uninstalled) =>
  JSON.stringify(
    settingsWithPluginsOff(
      assembled.catalog.core,
      restoreSettings(JSON.parse(settings)),
      JSON.parse(ids) as string[],
      uninstalled,
    ) ?? null,
  )

// 設定 settings から UI マッピングの差分を消した設定（もう無ければ null）。常駐が書く（matomezu reset-ui-mapping）
;(
  globalThis as { matomezuSettingsWithMappingChangesCleared?: (settings: string) => string }
).matomezuSettingsWithMappingChangesCleared = settings =>
  JSON.stringify(
    settingsWithMappingChangesCleared(assembled.catalog.core, restoreSettings(JSON.parse(settings))) ?? null,
  )

// ビルトインプラグインの id（追加プラグインの依存先に書けない物）
;(globalThis as { matomezuBuiltinPlugins?: () => string }).matomezuBuiltinPlugins = () =>
  JSON.stringify(BUILTIN.map(p => p.id))

// 有効のプラグインの id（ビルトインプラグインと、無効で組んでいない追加プラグイン。今の組の物）。ペアリングしたホストに伝える
;(globalThis as { matomezuEnabledPlugins?: () => string }).matomezuEnabledPlugins = () =>
  JSON.stringify(
    [...BUILTIN, ...lastAdded].map(p => p.id).filter(id => !assembled.catalog.core.disabledPlugins.has(id)),
  )

// 追加プラグインが借りる名前ごとの、出している名前の一覧（ホストが変換で確かめる）。画面の表は React を持たないので、作るときに埋め込む
const UI_EXPORTS = uiExports()
;(globalThis as { matomezuModuleNames?: () => string }).matomezuModuleNames = () =>
  JSON.stringify({
    engine: Object.fromEntries(Object.entries(MODULES).map(([name, m]) => [name, Object.keys(m).sort()])),
    ui: UI_EXPORTS,
  })

;(
  globalThis as {
    matomezuUse?: (added: readonly Plugin[], settings?: string, alsoOff?: string, closures?: string) => string
  }
).matomezuUse = use

;(globalThis as { matomezuAiCatalog?: () => string }).matomezuAiCatalog = () => JSON.stringify(aiCatalog(assembled))

// AI に見せる設定に、AI が利用者に頼める項目（base の proposable）の今の値を足した物
const settingsForAI = (catalog: CoreCatalog, settings: Settings): Settings => ({
  ...aiSettings(catalog, settings),
  ...Object.fromEntries(
    proposableSettings(catalog).flatMap(d => {
      const value = userSetting(catalog, settings, d.id)
      return value === undefined ? [] : [[d.id, value]]
    }),
  ),
})

// AI が読む設定（MCP 公開ツールの read_settings。頼める項目の今の値も）: 残した設定から、利用者だけが変える項目と機能台帳に無い項目を除き、値が無いか形に合わない項目は既定にする
;(globalThis as { matomezuReadSettings?: (settings: string) => string }).matomezuReadSettings = settings =>
  JSON.stringify(settingsForAI(assembled.catalog.core, restoreSettings(JSON.parse(settings))))

// ビジターの窓に渡す設定: 残した設定 settings のうち、ビジターの窓に値を渡す項目の値だけ
;(globalThis as { matomezuVisitorSettings?: (settings: string) => string }).matomezuVisitorSettings = settings =>
  JSON.stringify(visitorSettings(assembled.catalog.core, restoreSettings(JSON.parse(settings))))

// 置き場所から読んだままのページとフォルダの行（と行の鍵）から組んだブックを今の機能台帳で確かめ、warning のあるブック（ブックごと読めない W005・W006・読めないページを持つ W027〜W029、一部に無い物がある W007）の
// id・番号・warning の 1 行・文に埋める値（params）と、ブックごと読めないか（unreadable）を返す（常駐が一覧に持ち、読めないブックは画面にも渡す）
;(globalThis as { matomezuCheckBooks?: (rows: string) => string }).matomezuCheckBooks = rows =>
  checkBookLines(assembled, rows)

// ブックの外のページを今の機能台帳で確かめ、読めるが機能台帳に無い物を持つページ（W007）の id → warning の 1 行を返す（常駐が一覧に持つ）
;(globalThis as { matomezuCheckOutsidePages?: (pages: string) => string }).matomezuCheckOutsidePages = pages =>
  checkOutsidePageLines(assembled, pages)

// ページの行の全部と利用者の設定とレコードの全部とアノテーションの並びの全部が指すアセットの id と、全部で答えられたか
// （{ ids, sure }。常駐が起動のときに、指されないアセットを消すのに使う。core/assets.ts）
;(
  globalThis as {
    matomezuAssetsInUse?: (pages: string, settings: string, records: string, annotations: string) => string
  }
).matomezuAssetsInUse = (pages, settings, records, annotations) =>
  JSON.stringify(
    assetsInUse(
      assembled.catalog.core,
      JSON.parse(pages) as unknown[],
      restoreSettings(JSON.parse(settings)),
      restoreRecords(JSON.parse(records)),
      JSON.parse(annotations) as unknown[],
    ),
  )

// ページの行の全部 pages のうち、アセット asset を指すページの id（JSON の並び。core/assets.ts）。落としたファイルと同じアセットを指すページを、画面から頼まれて引く
;(globalThis as { matomezuAssetPages?: (pages: string, asset: string) => string }).matomezuAssetPages = (
  pages,
  asset,
) => JSON.stringify(pagesUsingAsset(assembled.catalog.core, JSON.parse(pages) as unknown[], asset))

// ページを使っている所（core/page-users.ts）: ページ targets（JSON の並び）のそれぞれを使っている、見える所のページ。書庫の行の全部 pages・folders から引く。
// 常駐が、完全に消す前の確かめに画面から頼まれて呼ぶ
;(globalThis as { matomezuPageUsers?: (pages: string, folders: string, targets: string) => string }).matomezuPageUsers =
  (pages, folders, targets) =>
    JSON.stringify(
      pageUsersOf(
        assembled.catalog.core,
        JSON.parse(pages) as unknown[],
        JSON.parse(folders) as unknown[],
        JSON.parse(targets) as string[],
      ),
    )

// 残したフォルダの行の全部（書庫ホーム・フォルダ・ブック・バインダ。行の鍵で受ける）とページの行の id の全部が木の決まりを守るかを確かめ、破れていれば warning（W030）の 1 行を、守っていれば空の文字列を返す
// （常駐が一覧に持つ。データには手を付けない）
;(globalThis as { matomezuCheckLibrary?: (folderKeys: string, pages: string) => string }).matomezuCheckLibrary = (
  folderKeys,
  pages,
) => checkLibraryLine(folderKeys, pages)

// 残したアノテーションを今の機能台帳で確かめ、効かないもの（種類が無い W018・形が合わない W019）の warning の 1 行ずつを返す（常駐がログに書く）。
// 受けるのは、ブックと、そのページごとのアノテーション（ページの id → 並び）の組。読めないブックのページのアノテーションは確かめない
;(globalThis as { matomezuCheckAnnotations?: (pairs: string) => string }).matomezuCheckAnnotations = pairs =>
  checkAnnotationLines(assembled, pairs)

// システムフォルダの定義の id → AI に見せる名前（英語の文言）と中に映すバックヤードの行の id。read_folder でシステムフォルダの名前と中身に使う
;(globalThis as { matomezuSystemFolders?: () => string }).matomezuSystemFolders = () => systemFoldersOf(assembled)

// AI に見せる種類 kind のレコードの一覧（read_records）の、種類の全部を読む道: where（項目 → 値）に合う物を、載せる物と載せない物（aiListed）に分け、unlisted（hide・include・only）の物の id と 1 行（aiBrief）を、
// 並びの鍵（aiOrder。無ければ id）の順に返す（core/ai-list.ts）。hide のときは、載せなかった数も返す。指す先のレコードは、ホストの読み口から引く。AI に見せない種類・無い種類は null
;(
  globalThis as {
    matomezuAiRecords?: (kind: string, records: string, where: string, unlisted: string) => string
  }
).matomezuAiRecords = (kind, records, where, unlisted) => aiRecordsOf(assembled, kind, records, where, unlisted)

// 種類 kind のレコード ids（JSON の並び）の id → AI に見せるバックヤードのブックの並び（read_records の全文に添える。folders は書庫のフォルダの行の全部〈JSON の並び〉）
;(globalThis as { matomezuRecordBooks?: (kind: string, ids: string, folders: string) => string }).matomezuRecordBooks =
  (kind, ids, folders) => recordBooksOf(assembled, kind, ids, folders)

// 今の機能台帳で、常駐がビジターの窓に渡す前に削るのに使う物（visitor.ts）: 一番上のフォルダの行 rows（JSON の並び。バックヤード・ゴミ箱・読めない物のフォルダ）から決めた、
// ビジターの窓に見せない書庫の id と、見せるアノテーションの種類の id
;(globalThis as { matomezuVisitorShown?: (rows: string) => string }).matomezuVisitorShown = rows =>
  JSON.stringify({
    hidden: visitorHiddenOf(assembled.catalog.core, JSON.parse(rows)),
    annotations: visitorNotesOf(assembled.catalog.core),
  })

// 今の機能台帳の、レコードの種類と索引キーの宣言（常駐が置き場所に伝える。索引キーは宣言の順）
;(globalThis as { matomezuKinds?: () => string }).matomezuKinds = () => kindsOf(assembled)

// AI に見せる種類 kind のレコードの並び records（JSON。常駐が索引キーで探して並べた、その件数だけ）の、一覧の行: id・種類が添えるフィールド（aiRow）・題（brief）。
// 並びは受けた順のまま。形に合わない・種類の関数が投げたレコードは id だけの行にする（数と続きが食い違わないように）
;(globalThis as { matomezuAiRows?: (kind: string, records: string) => string }).matomezuAiRows = (kind, records) =>
  aiRowsOf(assembled, kind, records)

// 種類 kind のレコード records（JSON の並び）の、read_records の全文（id・ids）で AI に返す中身（aiFull。受けた順のまま）。aiFull を書かない種類は null
;(globalThis as { matomezuAiFulls?: (kind: string, records: string) => string }).matomezuAiFulls = (kind, records) =>
  aiFullsOf(assembled, kind, records)

// 種類 subject のレコード records（JSON。id → レコード）の、索引キーの値（id → 名前 → 値）。常駐が、宣言が変わったあとに置き場所へ入れ直すのに引く
;(globalThis as { matomezuKeysOf?: (subject: string, records: string) => string }).matomezuKeysOf = (
  subject,
  records,
) => keysOf(assembled, subject, records)

// 種類 subject のレコード records（JSON。id → レコード）の、横断検索に使う文字（id → 題と本文）。常駐が、探す文字を入れ直すのに引く（形に合わないレコードは含めない）
;(globalThis as { matomezuSearchTextsOf?: (subject: string, records: string) => string }).matomezuSearchTextsOf = (
  subject,
  records,
) => searchTextsOf(assembled, subject, records)

// 種類 subject のレコード records（JSON。id → レコード）の、親（refers の先頭 1 件。id → {subject, id}）。refers を書かない種類・指す先の無いレコード・形に合わないレコードは含めない
;(globalThis as { matomezuParentsOf?: (subject: string, records: string) => string }).matomezuParentsOf = (
  subject,
  records,
) => parentsOf(assembled, subject, records)

// 常駐と core が種類で引く役（参加者・ワークルーム。core/def/subject.ts の SUBJECT_ROLE_FIELDS）ごとの、対象の定義の id（役を名乗る定義が無ければ入れない）
;(globalThis as { matomezuSubjectRoles?: () => string }).matomezuSubjectRoles = () => subjectRolesOf(assembled)

// 今の対象の定義と違う版で書いたレコードの行 rows（JSON。[{subject, id, record, defVersion}]）を今の版に合わせた物: 書き直す物 migrated と、
// 使わない物の warning の 1 行ずつ（W042・W025）と、移し替えた数（種類のプラグインごと）。常駐が種類を伝えたあとに引き、migrated を 1 回で書く
;(globalThis as { matomezuMatchRecordVersions?: (rows: string) => string }).matomezuMatchRecordVersions = rows => {
  const done = matchRecordVersions(assembled.catalog.core, JSON.parse(rows))
  return JSON.stringify({ ...done, warnings: done.warnings.map(warningLine) })
}

// ページの写しを持つ種類 subject（kinds の pageCopies）のレコード records（JSON。id → レコード）の写しを、今の定義の版に合わせた物: 書き直す物 migrated と、
// 移し替えられない写しを持つレコードの warning の 1 行ずつ（W043）と、移し替えた写しの数（プラグインごと）。常駐が種類を伝えたあとに引き、migrated を 1 回で書く
;(globalThis as { matomezuMatchPageCopies?: (subject: string, records: string) => string }).matomezuMatchPageCopies = (
  subject,
  records,
) => {
  const done = matchPageCopies(assembled.catalog.core, subject, JSON.parse(records))
  return JSON.stringify({ ...done, warnings: done.warnings.map(warningLine) })
}

// 残したレコードを今の機能台帳で確かめ、効かないレコード（種類が無い W024・形が合わない W025。形のほかの確かめを書いた種類はその warning。郵便なら、郵便の種類が無い W022・形が合わない W023）の warning の 1 行ずつを返す（常駐がログに書く）
;(globalThis as { matomezuCheckRecords?: (records: string) => string }).matomezuCheckRecords = records =>
  JSON.stringify(checkRecords(assembled.catalog.core, restoreRecords(JSON.parse(records))).map(warningLine))

// ステージエントリ（ブックか、ブックの外のページ）とそのページごとのアノテーションの組ごとに、AI に見せる並び（annotationsForAi。付いているページと、AI の応えを待っているか。ブックのページの順）を返す。
// 読めないブックのページのアノテーションは、待たないものとして返す
;(globalThis as { matomezuAiAnnotations?: (pairs: string) => string }).matomezuAiAnnotations = pairs =>
  aiAnnotationsOf(assembled, pairs)

// ステージエントリとそのページごとのアノテーションの組ごとに、待っている物を AI に知らせる 1 行（annotationBriefs。ページの id → アノテーションの id → 1 行）を返す。読めないブックは空
;(globalThis as { matomezuAiBriefs?: (pairs: string) => string }).matomezuAiBriefs = pairs =>
  aiBriefsOf(assembled, pairs)

// レコードとそのアノテーションの組（{subject, id, record, annotations} の並び）ごとに、AI に見せる並び（付いているレコードと、AI の応えを待っているか）と、待っている物を知らせる 1 行を返す
;(globalThis as { matomezuAiRecordAnnotations?: (items: string) => string }).matomezuAiRecordAnnotations = items =>
  aiRecordAnnotationsOf(assembled, items)

// ブック・ブックの外のバインダの id とそのアノテーションの組（{id, annotations} の並び）ごとに、AI に見せる並び（付いているブックかバインダと、AI の応えを待っているか）と、待っている物を知らせる 1 行を返す
;(globalThis as { matomezuAiBookAnnotations?: (items: string) => string }).matomezuAiBookAnnotations = items =>
  aiBookAnnotationsOf(assembled, items)

// ブックのページごとの、形の描いた位置と大きさ（base の aiPlacedOf。AI の read_book に添える）。読めないブックは null、プレゼンテーションが答えないページは載せない
;(globalThis as { matomezuAiPlaced?: (book: string) => string }).matomezuAiPlaced = book => placedForAi(assembled, book)

// ページ 1 枚（ブックの中のページでも、ブックの外のページでも）の、形の描いた位置と大きさ・文字が全部は出ない物・描いた色（ai-page.ts の pageLookForAi。AI の read_page に添える）。
// settings は利用者の設定（JSON）。読めないページか、プレゼンテーションが答えない物は添えない。part が background なら、ページの背景の形の分（AI の read_background）
;(
  globalThis as { matomezuAiPageLook?: (page: string, settings: string, within: string, part: PagePart) => string }
).matomezuAiPageLook = (page, settings, within, part) => pageLookForAi(assembled, page, settings, within, part)

// AI に見せるページ（read_page の page）: 背景を持つタイプのページの slide（背景の形）は、図形の情報（位置・大きさ・形の種類など）を見せず、
// 背景があることと、背景の形が持つ名前（形の定義の labelOf。文字枠なら書いた文字。重ねの順）だけを background に入れる。背景を持たないタイプと、背景の無いページはそのまま返す。
// ページを持つブック book（ブックの外なら空）がバックヤードに直に在り、タイプが aiDrawn を持てば、ビューが描く物を drawn に置く（backyards は書庫のバックヤードの行。レコードは常駐が読み口を置いている間に読む）。
// part が background なら、ページの背景の形だけのページ（AI の read_background。背景を持たないタイプのページは null）
;(
  globalThis as { matomezuAiPage?: (page: string, book: string, backyards: string, part: PagePart) => string }
).matomezuAiPage = (page, book, backyards, part) => pageForAi(assembled, page, { book, backyards }, part)

// ページの背景の形の id（重ねの順。AI の read_background で、背景の形に付いたアノテーションを選ぶのに使う）。背景を持たないタイプのページと、読めないページは null
;(globalThis as { matomezuAiBackgroundIds?: (page: string) => string }).matomezuAiBackgroundIds = page =>
  backgroundIdsForAi(assembled, page)

// AI に見せるバインダ背景のページ（read_book のバインダの background）: id と、形の数（shapes）と、形が持つ名前（texts）だけ。読めないページは null
;(globalThis as { matomezuAiBinderBackground?: (page: string) => string }).matomezuAiBinderBackground = page =>
  binderBackgroundForAi(assembled, page)

// AI の read_page の目次（outline）: AI に見せるページ（背景は名前だけ。matomezuAiPage）の items と slide を、物ごとの id・item・size（JSON にしたときの文字数）にした物。ほかの項目はそのまま。
// ビューが描く物があれば、drawn をその目次（aiDrawn の outline）にする。part が background なら、ページの背景の形の目次
;(
  globalThis as { matomezuAiPageOutline?: (page: string, book: string, backyards: string, part: PagePart) => string }
).matomezuAiPageOutline = (page, book, backyards, part) => pageOutlineForAi(assembled, page, { book, backyards }, part)

// ページ page（JSON）の中の、どの深さの形も、つなぐものも、id で探した物と、その物と子の形の id の全部（AI の read_page の item。ビューが描く物の id なら、その 1 つ）。無ければ null。
// part が background なら、ページの背景の形から探す（AI の read_background）
;(
  globalThis as {
    matomezuAiItem?: (page: string, id: string, book: string, backyards: string, part: PagePart) => string
  }
).matomezuAiItem = (page, id, book, backyards, part) => itemForAi(assembled, page, id, { book, backyards }, part)

// アノテーションの並びから、プラグイン plugin が足した種類（種類の id の持ち主が plugin）の物を除く（利用者がプラグインを外したときに常駐が消す）
;(globalThis as { matomezuAnnotationsWithout?: (plugin: string, list: string) => string }).matomezuAnnotationsWithout =
  (plugin, list) => annotationsWithout(plugin, list)

// ページの行 page（JSON）の、ページメタだけの行（常駐が、ページの中身を持たない窓に送る）
;(globalThis as { matomezuPageMetaRow?: (page: string) => string }).matomezuPageMetaRow = (page: string) =>
  JSON.stringify(pageMetaRowOf(JSON.parse(page) as PageRow))

// 利用者トリガートークのときに行うアクション（runsWhenUserTalks）の id（常駐が、アノテーションのある読めるページごとに行う）
;(globalThis as { matomezuTalkActions?: () => string }).matomezuTalkActions = () =>
  JSON.stringify(talkActions(assembled.catalog.core))

// AI が参加を頼むときに行うアクション（runsWhenAIJoins）と、要求をキャンセルとして終えるアクション（cancelsJoinRequest。無くてもよい）の id（参加者を作るアクションが無ければ null。常駐が MCP の join と、窓のアクションの知らせで使う）
;(globalThis as { matomezuJoinActions?: () => string }).matomezuJoinActions = () =>
  JSON.stringify(joinActions(assembled.catalog.core))

// 常駐が参加のアクションに渡す引数の名前（core の JOIN_ARG_NAMES・ACCEPT_ARG_NAMES。常駐のテストだけが読み、Go が渡す名前と比べる）
;(globalThis as { matomezuJoinArgNames?: () => string }).matomezuJoinArgNames = () =>
  JSON.stringify({ join: JOIN_ARG_NAMES, accept: ACCEPT_ARG_NAMES })

// 参加者のセッションが終わったときに行うアクション（runsWhenAIEnds）の id（無ければ null。常駐が、セッションの終わった参加者を退室させるのに行う）
;(globalThis as { matomezuEndActions?: () => string }).matomezuEndActions = () =>
  JSON.stringify(endActions(assembled.catalog.core))

// ペアリングと、ペアリングしたホストとのつながりについて常駐が利用者として行うアクション（runsBetweenHosts）の、役ごとの id（常駐が、ホストどうしの入口で使う）
;(globalThis as { matomezuHostActions?: () => string }).matomezuHostActions = () =>
  JSON.stringify(hostActions(assembled.catalog.core))

// 留守受けレシーバーの id の並び（常駐が、ほかのホストから届いたレシーバー宛ての封筒を、窓が無い間・プラグインメッセージを受けない間も通すか決める）
;(globalThis as { matomezuUnattendedReceivers?: () => string }).matomezuUnattendedReceivers = () =>
  JSON.stringify(unattendedReceivers(assembled.catalog.core))

// 参加者が時点 nowMs（ミリ秒）で生きているか（wake は起こす知らせを渡せる matomezu watch がつながっているか。利用者の設定の参加の有効時間で決まる。
// 常駐が、同じ名前の参加者を引き継げるかと、ワークルームの一覧の生きているかを決めるのに読む）
;(
  globalThis as {
    matomezuParticipantAlive?: (settings: string, calledAt: string, wake: string, nowMs: number) => boolean
  }
).matomezuParticipantAlive = (settings, calledAt, wake, nowMs) =>
  isParticipantAlive(
    assembled.catalog.core,
    restoreSettings(JSON.parse(settings)),
    { calledAt: calledAt || undefined, wake: WAKE_REACH.find(w => w === wake) ?? "none" },
    nowMs,
  )

// 最後に呼ばれた時刻 calledAt から有効時間が過ぎる時点（ミリ秒。無ければ 0。常駐が、ワークルームの一覧を直す時点を決めるのに読む）
;(
  globalThis as { matomezuParticipantLapsesAt?: (settings: string, calledAt: string) => number }
).matomezuParticipantLapsesAt = (settings, calledAt) =>
  participantLapsesAt(assembled.catalog.core, restoreSettings(JSON.parse(settings)), calledAt || undefined) ?? 0

// 実行ログが入か（利用者の設定で決まる。常駐が、AI の呼び出しを持つかを決めるのに読む）
;(globalThis as { matomezuDeveloperLogOn?: (settings: string) => boolean }).matomezuDeveloperLogOn = settings =>
  developerLogOn(assembled.catalog.core, restoreSettings(JSON.parse(settings)))

// 常駐が新しい版を自分で確かめるか（利用者の設定で決まる。常駐が、確かめる前に読む）
;(globalThis as { matomezuUpdateCheck?: (settings: string) => boolean }).matomezuUpdateCheck = settings =>
  updateCheckOn(assembled.catalog.core, restoreSettings(JSON.parse(settings)))

// ほかのホストとつなぐか・LAN のほかのマシンのブラウザから画面を使うか・ホスト名・利用者名・アバター（アセットの id。無ければ空）・AI 用ホストリストに載せるこのホストのワークルーム（利用者の設定で決まる。常駐が、ホストどうしの入口を開け閉めする前と、
// AI にワークルームの一覧を答える前に読む。ホスト名は無ければ空）
;(globalThis as { matomezuHostSettings?: (settings: string) => string }).matomezuHostSettings = settings => {
  const s = restoreSettings(JSON.parse(settings))
  return JSON.stringify({
    connect: connectHostsOn(assembled.catalog.core, s),
    lanScreen: lanScreenOn(assembled.catalog.core, s),
    name: hostNameOf(assembled.catalog.core, s) ?? "",
    userName: userNameOf(assembled.catalog.core, s),
    avatar: avatarOf(assembled.catalog.core, s),
    listedWorkrooms: listedWorkroomsOf(assembled.catalog.core, s),
  })
}

// 参加を利用者に伝える文（利用者の言語。userLang は利用者の窓の今の言語。常駐が、UserPromptSubmit のフックの systemMessage に使う）
;(
  globalThis as { matomezuJoinedText?: (settings: string, userLang: string, workroom: string) => string }
).matomezuJoinedText = (settings, userLang, workroom) => joinedText(assembled, settings, userLang, workroom)

// AI のプログラムの画面に部品が matomezu を開くボタンを出すかと、ボタンの字（常駐が、部品に答える）
;(globalThis as { matomezuOpenChoice?: (settings: string, userLang: string) => string }).matomezuOpenChoice = (
  settings,
  userLang,
) => openChoice(assembled, settings, userLang)

// ワークルーム（id）が、このホストの利用者が選んだ管理者のワークルームか（管理者の印が指し、利用者が王冠で選んだ物。受け入れで自動に付いた印は数えない。常駐が、同じホストの管理者の AI 間メッセージに利用者の頼みの印を付けるかに読む。読み口を置いている間に呼ぶ）
;(globalThis as { matomezuIsChosenAdminWorkroom?: (workroom: string) => boolean }).matomezuIsChosenAdminWorkroom =
  workroom => isChosenAdminWorkroom(assembled, workroom)

// ワークルーム（id と名前）に参加している AI のセッションの作業名（利用者の設定が書くのを止めていれば off。常駐が、話しかけとターンの終わりのフックに答える）
// 作業はレコードから決まるので、常駐が読み口を置いている間に呼ぶ
;(
  globalThis as {
    matomezuWorkTitle?: (settings: string, userLang: string, workroom: string, name: string) => string
  }
).matomezuWorkTitle = (settings, userLang, workroom, name) => workTitle(assembled, settings, userLang, workroom, name)

// ワークルームの名前から外れた（別の会話が入った・利用者が外した）セッションに書く名前（利用者の設定が書くのを止めていれば off。常駐が、話しかけのフックに答える）
;(
  globalThis as { matomezuLeftTitle?: (settings: string, userLang: string, name: string) => string }
).matomezuLeftTitle = (settings, userLang, name) => leftTitle(assembled, settings, userLang, name)

// ワークルームそれぞれの作業の様子（working・idle・unknown。常駐が、ほかのホストに見せるワークルームの一覧に使う）。作業はレコードから決まるので、常駐が読み口を置いている間に呼ぶ
;(globalThis as { matomezuWorkroomActivities?: (workrooms: string) => string }).matomezuWorkroomActivities =
  workrooms => workroomActivities(assembled, workrooms)

// ワークルームの参加者が停滞しているか（facts は常駐だけが知る様子の JSON、now はミリ秒。常駐が、停滞の知らせと参加者の様子に使う）。作業はレコードから決まるので、常駐が読み口を置いている間に呼ぶ
;(
  globalThis as { matomezuWorkroomStall?: (workroom: string, facts: string, now: number, resting: string) => string }
).matomezuWorkroomStall = (workroom, facts, now, resting) => workroomStall(assembled, workroom, facts, now, resting)

// 常駐で利用者の言語が変わったときと機能台帳を組んだときに、登録された値ごとに行う書庫操作。
;(globalThis as { matomezuCatalogRuns?: (settings: string, fallback: string) => string }).matomezuCatalogRuns = (
  settings,
  fallback,
) => {
  const catalog = assembled.catalog.core
  const lang = langOf(catalog, restoreSettings(JSON.parse(settings || "{}")), userLangIn(catalog, fallback))
  const runs = [...catalog.actions.values()].flatMap(a =>
    a.runsOnCatalog
      ? enumValuesOf(catalog, a.runsOnCatalog).map(v => ({ action: a.id, value: v.id, provider: splitId(v.id).owner }))
      : [],
  )
  return JSON.stringify({ lang, runs })
}

// 待ち催促で常駐が利用者として行う物（rooms は参加者の居るワークルームと常駐だけが知る様子の JSON、now は時点のミリ秒。
// 常駐が停滞を確かめるたびに使う）。作業と郵便はレコードから決まるので、常駐が読み口を置いている間に呼ぶ
;(globalThis as { matomezuWaitNudges?: (rooms: string, now: number) => string }).matomezuWaitNudges = (rooms, now) =>
  waitNudges(assembled, rooms, now)

// ターンを終えたワークルームの参加者にマージを催促するか（facts は常駐だけが知る様子の JSON、branch はフックが読んだブランチの JSON。常駐が、ターンの終わりの知らせで使う）。
// 作業はレコードから決まるので、常駐が読み口を置いている間に呼ぶ
;(
  globalThis as { matomezuWorkroomMergeNudge?: (workroom: string, facts: string, branch: string) => string }
).matomezuWorkroomMergeNudge = (workroom, facts, branch) => workroomMergeNudge(assembled, workroom, facts, branch)

// ワークルームの参加者が、ほかの参加者の居る worktree を編集したときに、それぞれへ送る文（editor と other は組の片方ずつの JSON。
// 常駐が、編集のフックの知らせで使う）。作業はレコードから決まるので、常駐が読み口を置いている間に呼ぶ
;(globalThis as { matomezuWorktreeNudge?: (editor: string, other: string) => string }).matomezuWorktreeNudge = (
  editor,
  other,
) => worktreeNudge(assembled, editor, other)

// ターンを終えようとするワークルームの参加者に、今の作業を続けるよう促すか（facts は常駐だけが知る様子の JSON。常駐が、ターンの終わりのフックに答えるときに使う）。
// 作業はレコードから決まるので、常駐が読み口を置いている間に呼ぶ
;(globalThis as { matomezuWorkroomGoOnNudge?: (workroom: string, facts: string) => string }).matomezuWorkroomGoOnNudge =
  (workroom, facts) => workroomGoOnNudge(assembled, workroom, facts)

// ワークルームの AI の show を断るか（断るなら断りの文と答えたプラグインの JSON、断らなければ空）。常駐が読み口を置いている間に呼ぶ
;(globalThis as { matomezuWorkroomShowRefusal?: (workroom: string) => string }).matomezuWorkroomShowRefusal =
  workroom => workroomShowRefusal(assembled, workroom)

// ワークルームの作業のレコード（JSON。作業中でなければ空。常駐が、利用者トリガートークのときの作業を覚える）。常駐が読み口を置いている間に呼ぶ
;(globalThis as { matomezuWorkroomWorkKey?: (workroom: string) => string }).matomezuWorkroomWorkKey = workroom =>
  workroomWorkKey(assembled, workroom)

// AI のワークルームの作業机（AI の read_folder と参加の文に出す。folders は書庫のフォルダの行の全部〈JSON の並び〉）。作業はレコードから決まるので、常駐が読み口を置いている間に呼ぶ
;(globalThis as { matomezuMyWorkdesk?: (workroom: string, folders: string) => string }).matomezuMyWorkdesk = (
  workroom,
  folders,
) => myWorkdesk(assembled, workroom, folders)

// 参加した AI に、参加を伝える文に続けて渡す文（ワークルーム自身のワーカーブックのノートなど。folders は書庫のフォルダの行の全部〈JSON の並び〉、budget はこの文に使える字数）。
// レコードとブックは、常駐が読み口を置いている間に呼ぶ
;(
  globalThis as {
    matomezuJoinedBriefing?: (
      settings: string,
      workroom: string,
      folders: string,
      budget: number,
      part: "all" | "role",
    ) => string
  }
).matomezuJoinedBriefing = (settings, workroom, folders, budget, part) =>
  joinedBriefing(assembled, settings, workroom, folders, budget, part)

// ワークルームの AI が、ターンを終える前にする、前の作業の事とノートを書いて会話を空にする頼み（引継ぎ対象チケットが無ければ空。常駐が、ターンの終わりのフックに答える）。
// 引継ぎ対象チケットはレコードから決まるので、常駐が読み口を置いている間に呼ぶ
;(globalThis as { matomezuHandoffDue?: (workroom: string) => string }).matomezuHandoffDue = workroom =>
  handoffDue(assembled, workroom)

// AI の頼みの引数の中の、id の入る所の道（idRef の印の所と、許可スコープが名乗る引数）。常駐が、id の先頭 8 文字を完全な id に直す所と、断る所を分けるのに引く
;(globalThis as { matomezuActionIdPaths?: (action: string, args: string) => string }).matomezuActionIdPaths = (
  action,
  args,
) => actionIdPathsOf(assembled, action, args)

// アクションを行うのに常駐が渡す物: 対象の種類（レコードが対象でなければ null）と、中身を読む物の id（entries。アクションの readsLibrary が引数 args〈JSON〉から答えた並び。
// 引数が形に合わなければ空）と、書庫からはページメタだけを読むか（names。そうならページはページメタだけの行で渡せる）。常駐が、行う前にどのレコードとページを渡すかを決めるのに引く
;(globalThis as { matomezuActionNeeds?: (action: string, args: string) => string }).matomezuActionNeeds = (
  action,
  args,
) => actionNeedsOf(assembled, action, args)

// アノテーションの並びから、期限（種類の expiresAt）が時点 now より前の物を除く（kept の id の物は除かない。利用者が直している物）。常駐が時間で消す
;(
  globalThis as {
    matomezuUnexpired?: (list: string, settings: string, now: string, kept: string, resting: string) => string
  }
).matomezuUnexpired = (list, settings, now, kept, resting) => unexpiredOf(assembled, list, settings, now, kept, resting)

// アノテーションの並びから、送り先のワークルーム（種類の recipient）が rooms（ワークルームの id の並び）に無い物を除く。
// 種類を足したプラグインを無効にしていた間にワークルームが消えた物を、その種類が機能台帳に戻ったときに常駐が消す
;(globalThis as { matomezuSentToRooms?: (list: string, rooms: string) => string }).matomezuSentToRooms = (
  list,
  rooms,
) => sentToRooms(assembled, list, rooms)

// 窓が見つけて送ってきた warning（{code, plugin, params} の並び）を、warning の表の 1 行ずつにする（常駐が集めてログと AI に出す）。
// 表に無い番号・形の合わないものは捨てる（窓が作った文は使わない）
;(globalThis as { matomezuWarningLines?: (warnings: string) => string }).matomezuWarningLines = warnings =>
  windowWarningLines(warnings)

// 書庫を今の機能台帳に合わせて整える: 読めない物を読めない物のフォルダへ移し、読めるようになった物を戻す（core/library-settle.ts の settleLibrary。名前は利用者の設定 settings の言語で比べる。移した時刻は now）。
// 常駐が起動したときと機能台帳が変わったときに、置き場所の行の全部 pages・folders で呼ぶ。返すのは、書く行の変わり（engine の Output の pages・folders と同じ形）と、
// 移した物（id と理由の番号）と戻した物の id と、名前に番号を付けた物（id と付けた名前）と、そのあとの warning W032 の 1 行（読めない物が無ければ空）と、
// そのあとの読めない物のフォルダの直下の物ごとの、原因の定義のプラグイン（owners。library.ts の unreadableOwnersOf）。
// 読めない物のフォルダの行が形に合わなければ broken（何も書かない）
;(
  globalThis as {
    matomezuSettleLibrary?: (pageKeys: string, folderKeys: string, settings: string, now: string) => string
  }
).matomezuSettleLibrary = (pageKeys, folderKeys, settings, now) =>
  settleLibraryOf(assembled, pageKeys, folderKeys, settings, now)

// 設定 settings で無効の追加プラグインに加えて ids の追加プラグイン（常駐が、それで依存先が足りなくなる物も足して渡す）も無効にしたら、読めない物のフォルダへ移る物（移す順。書かない）。今の組は替えずに別に組み、
// 常駐が移すときと同じ settleLibrary で決める。読めない物のフォルダの行が形に合わなければ broken
;(
  globalThis as {
    matomezuMovedIfOff?: (ids: string, pages: string, folders: string, settings: string, now: string) => string
  }
).matomezuMovedIfOff = (ids, pages, folders, settings, now) => {
  const off = new Set(JSON.parse(ids) as string[])
  const restored = restoreSettings(JSON.parse(settings))
  for (const id of disabledPluginsOf(
    assembled.catalog.core,
    restored,
    lastAdded.map(p => p.id),
  ))
    off.add(id)
  const catalog = assemble(
    BUILTIN,
    lastAdded.map(p => (off.has(p.id) ? withoutParts(p) : p)),
    BUILTIN_CONTROL_CENTER,
  ).catalog.core
  return movedIfOffOf(catalog, pages, folders, restored, now)
}

// 書庫を整えるのに失敗した訳 reason（library.ts の SETTLE_FAILURES の鍵）の warning W033 の 1 行。常駐が、失敗している間だけ持つ
;(globalThis as { matomezuSettleFailed?: (reason: string) => string }).matomezuSettleFailed = reason =>
  settleFailedLine(reason)

// 配布元を読む。取り外すプラグインを指定したときは消す行の変わりを返す。
;(globalThis as { matomezuCatalogRows?: (rows: string, plugin: string) => string }).matomezuCatalogRows = (
  rows,
  plugin,
) => catalogRowsOf(assembled.catalog.core, rows, plugin)

// 読めない物のフォルダの直下の物 id を完全に消す行の変わり（core/library-settle.ts の purgedRows）と、そのあとの warning W032 の 1 行。直下に無ければ none
;(globalThis as { matomezuPurgedRows?: (pages: string, folders: string, id: string) => string }).matomezuPurgedRows = (
  pages,
  folders,
  id,
) => purgedRowsOf(assembled, pages, folders, id)

// 郵便添付にする物を運搬ファイルの中身にまとめる（carry.ts の packedForMailLine）
;(globalThis as { matomezuPackedForMail?: (input: string) => string }).matomezuPackedForMail = input =>
  packedForMailLine(assembled.catalog.core, input)

// 種類 subject の id のレコードのアーカイブの範囲（core/archive.ts の archiveScope。フォルダの行の全部 folders から。レコードは常駐から引く）。元のレコードが無ければ none
;(
  globalThis as { matomezuArchiveScope?: (folders: string, subject: string, id: string) => string }
).matomezuArchiveScope = (folders, subject, id) => archiveScopeOf(assembled, folders, subject, id)
// 読んだプロジェクトアーカイブの、中身だけで決まる確かめ（core/archive-import.ts。レコードとページは少しずつ受ける。入力は archive.ts の同じ名前の関数）
;(globalThis as { matomezuArchiveStagedRecords?: (input: string) => string }).matomezuArchiveStagedRecords = input =>
  archiveStagedRecordsOf(assembled, input)
;(globalThis as { matomezuArchiveStagedPages?: (input: string) => string }).matomezuArchiveStagedPages = input =>
  archiveStagedPagesOf(assembled, input)
;(globalThis as { matomezuArchiveStagedBooks?: (input: string) => string }).matomezuArchiveStagedBooks = input =>
  archiveStagedBooksOf(input)
;(globalThis as { matomezuArchiveBooksUsing?: (input: string) => string }).matomezuArchiveBooksUsing = input =>
  archiveBooksUsingOf(assembled, input)
;(globalThis as { matomezuArchiveStagedScope?: (input: string) => string }).matomezuArchiveStagedScope = input =>
  archiveStagedScopeOf(assembled, input)
// 読んだプロジェクトアーカイブの、インポートの下見（core/archive-import.ts。入力は archive.ts の archivePreviewOf）
;(globalThis as { matomezuArchivePreview?: (input: string) => string }).matomezuArchivePreview = input =>
  archivePreviewOf(assembled, input)
// 読んだプロジェクトアーカイブの、インポートで書く物（core/archive-import.ts の importWrites。入力は archive.ts の archiveImportOf）
;(globalThis as { matomezuArchiveImport?: (input: string) => string }).matomezuArchiveImport = input =>
  archiveImportOf(assembled, input)

// 常駐が呼ぶ口: JSON の文字列で受けて返す
;(globalThis as { matomezuPerform?: (input: string) => string }).matomezuPerform = input =>
  JSON.stringify(perform(assembled, JSON.parse(input) as Input))

// 通知に添える指示。常駐が読み口を置いている間に呼ぶ
;(
  globalThis as { matomezuNoticeInstructions?: (event: string, room: string, ai: string, model: string) => string }
).matomezuNoticeInstructions = (event, room, ai, model) => noticeInstructions(assembled, event, room, ai, model)
