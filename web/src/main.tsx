// 画面の入口: ホストクライアント（ホストに頼むもの）から残したページとフォルダの行と設定を読み、ビルトインプラグインと見た目でインスタンスを作り、React の根に Screen を描く。行ったアクションと外の変化はホストクライアントを通してやり取りし、画面の場所は URL と行き来させる。
// 常駐につながらないときは、つながるまで待つ（起動の失敗なので画面には出さない）。描いて止める（ビルトインプラグインだけでインスタンスを作り、1 つの UI マッピングで描き、常駐ともブラウザの URL ともやり取りしない）のは 2 つのとき:
// 常駐がこのブラウザを知らないとき（ブックも設定も読まずに、開き方の案内）と、ホストが足した追加プラグインのどれかを組めないとき（知らせのつながりを閉じ、起動エラーの画面）。
// 同じブラウザのビジターの窓が多すぎて常駐がつながないときは、同じ描き方で案内を描いて待ち、つながったら片付けて画面を組む。
// ホストが足した追加プラグインは、ホストクライアントが読んだものをビルトインプラグインの後ろに足す。追加プラグインが借りる実物（plugin-modules）は、読む前に globalThis.__matomezuModules に置く
import { StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { USER, VISITOR } from "./core/actor"
import { fail } from "./core/errors"
import { enterAppPanel } from "./host-client/app-panel"
import type { HostClient, Loaded } from "./host-client/client"
import { followClipboard } from "./host-client/clipboard"
import { drawRequestOf, drawShot } from "./host-client/draw"
import { loadFonts } from "./host-client/fonts"
import { followLocation } from "./host-client/location"
import { browserNet, reloadStoppedWindow } from "./host-client/net"
import { openClient } from "./host-client/open"
import { openedLang } from "./host-client/opened-lang"
import { enterPane } from "./host-client/pane"
import { followPrint } from "./host-client/print"
import { serverClient } from "./host-client/server"
import { browserCodeRedeemer } from "./host-client/server-requests"
import { pluginsNotAdded, pluginsNotAddedError } from "./host-client/startup-error"
import { browserWindowIo } from "./host-client/window-io"
import { UI_MODULES } from "./plugin-modules/ui"
import {
  BUILTIN_CONTROL_CENTER,
  BUILTIN_UI,
  builtinsIn,
  DEFAULT_LAYOUT,
  drawPageLayout,
  PANE_GUIDE_LAYOUT,
  SPLIT_LANGS,
  STARTUP_ERROR_LAYOUT,
  TOO_MANY_WINDOWS_LAYOUT,
  UNKNOWN_BROWSER_LAYOUT,
} from "./plugins/ui"
import { createMatomezu } from "./store/create"
import type { MatomezuInstance } from "./store/instance"
import type { StartupCause, StoreOptions } from "./store/options"
import { type LayoutDef, onlyOpened, placeAdded, placeAddedWithWarnings, shownLayout, withPageMenus } from "./ui/layout"
import { type AnyPluginUi, assembleUi, assembleUiOf, undeclaredUi, withoutUi } from "./ui/plugin"
import { MatomezuProvider } from "./ui/store-context"
import { WindowRoot } from "./ui/WindowRoot"
import "./ui/skin.css"

declare const MATOMEZU_PANEL: boolean
const panel = typeof MATOMEZU_PANEL !== "undefined" && MATOMEZU_PANEL
const fonts = panel ? { preloadFont: () => {} } : loadFonts()
;(globalThis as { __matomezuModules?: unknown }).__matomezuModules = UI_MODULES
const root = document.getElementById("root")
if (!root) fail("E202")
// 裏窓（AI に頼まれてページを描くために常駐が見えない形で起こしたブラウザの窓）は、知らせにつながらずにページ 1 枚を描いて止める
const shot = panel ? null : drawShot()
if (shot) await drawWith(root, shot)
// 内蔵ブラウザの窓は、つなぐ前にタブの鍵を持つ。持てないタブ（AI が開いたと分からない）には、案内だけを出す
const pane = panel ? await enterAppPanel() : await enterPane()
if (pane === "no-key") await stopWith(root, PANE_GUIDE_LAYOUT)
else if (pane !== "usual") browserNet.pane = pane
// 窓が多すぎる案内は、つながったら片付けてから画面を組む
let waiting: Promise<Root> | undefined
const opened = await openClient(serverClient, () => {
  waiting = drawStopped(root, TOO_MANY_WINDOWS_LAYOUT)
})
;(await waiting)?.unmount()
// HTTPS で開いた窓（ほかのマシンのブラウザ）は、開き方の案内で画面コードを打てる。内蔵ブラウザの窓（常駐が起動し直して、画面 cookie も鍵も無効になった）には、横で開く案内を出す
const { client, loaded } =
  opened.state === "opened"
    ? opened
    : await (pane === "usual"
        ? stopWith(root, UNKNOWN_BROWSER_LAYOUT, browserCodeRedeemer())
        : stopWith(root, PANE_GUIDE_LAYOUT))
const lang = openedLang([...BUILTIN_UI, ...enabledOf(loaded)], loaded.settings, browserWindowIo().lang)
const store = createMatomezu({
  plugins: await builtinsOrEnglish(lang, (text, e) => client.log(text, e)),
  controlCenter: BUILTIN_CONTROL_CENTER,
  saved: loaded.saved,
  settings: loaded.settings,
  actor: client.role() === "visitor" ? VISITOR : USER,
  observe: (done, answered) => client.observe(done, answered),
  aiEditTicket: change => client.reportAIEditTicket(change),
  visible: () => client.visible(),
  search: query => client.search(query),
  ...filesHostsOf(client),
  ...(loaded.unreadableNotice ? { unreadableNotice: loaded.unreadableNotice } : {}),
  unreadableHost: { purge: id => client.purgeUnreadable(id), movedIfOff: ids => client.movedIfOff(ids) },
  pageUsers: ids => client.pageUsers(ids),
  packCarryFile: entry => client.packCarryFile(entry),
  uninstallHost: { uninstall: id => client.uninstallPlugin(id), ifUninstalled: id => client.ifUninstalled(id) },
  installHost: {
    stage: source => client.stagePlugin(source),
    install: (staged, id) => client.installStaged(staged, id),
    unstage: staged => client.unstagePlugin(staged),
  },
  updateHost: { check: () => client.checkUpdate(), run: () => client.runUpdate(), log: () => client.updateLog() },
  backupHost: {
    list: () => client.backups(),
    take: () => client.takeBackup(),
    configure: settings => client.configureBackups(settings),
    restore: name => client.restoreBackup(name),
  },
  developerLogHost: {
    read: (epoch, after) => client.developerLog(epoch, after),
    clear: () => client.clearDeveloperLog(),
    watch: told => client.watchDeveloperLog(told),
  },
  archiveHost: {
    export: (subject, id, watch) => client.exportArchive(subject, id, watch),
    preview: (file, edits, watch) => client.previewArchive(file, edits, watch),
    import: (file, edits, replace, watch) => client.importArchive(file, edits, replace, watch),
  },
  hostsHost: { ask: request => client.askHosts(request) },
  browsersHost: {
    code: () => client.browserCode(),
    list: () => client.browsersInUse(),
    revoke: id => client.revokeBrowser(id),
  },
  ...(browserNet.pane
    ? {
        paneHost: {
          sending: browserNet.pane.sending,
          watch: browserNet.pane.watch,
          press: browserNet.pane.press,
          openUsualBrowser: () => client.openUsualBrowser(),
        },
      }
    : {}),
  messageHost: { answer: (id, answer) => client.answerMessage(id, answer) },
  permissionHost: {
    call: id => client.permissionCall(id),
    answer: (id, answer) => client.answerPermission(id, answer),
    denied: id => client.deniedCall(id),
    dismiss: id => client.dismissDenial(id),
  },
  log: (text, ...more) => client.log(text, ...more),
  ...browserWindowIo(fonts),
  reloadWindow: () => client.reload(),
  ...(loaded.unfinished ? { unfinished: loaded.unfinished } : {}),
})
const notAdded = addPlugins(store, loaded)
if (notAdded.length > 0) {
  for (const { name, reason } of notAdded) console.error(`plugin ${name} is not added:`, reason)
  client.closeEvents()
  const disable = (plugins: readonly StartupCause[]) => client.disableScreenPlugins(plugins)
  // 利用者の窓は、組めない追加プラグインをホストで無効に戻して読み直す（ホストは理由を W037 に残し、設定の「プラグイン」の行に出る）。
  // 無効にできなかったときと、ビジターの窓（書けない）は、起動エラーの画面で止める（途中で断られたら、断られた物から後ろを出す）
  let causes: readonly StartupCause[] = notAdded
  if (client.role() === "user") {
    const outcome = await pluginsNotAddedError(notAdded, disable).fix(notAdded)
    // fixed はホストクライアントが窓を読み直したあとに返るので、読み直すまで待つ
    if (outcome.state === "fixed") await new Promise<never>(() => {})
    if (outcome.state === "refused") causes = outcome.causes
  }
  await stopWith(root, STARTUP_ERROR_LAYOUT, {
    settings: loaded.settings,
    // ビジターの窓は書けないので、直す手を渡さない（ボタンを出さず、利用者の画面で開けば直ると出す）
    startupError:
      client.role() === "user" ? pluginsNotAddedError(causes, disable) : { kind: "plugins-not-added", causes },
    reloadWindow: () => client.reload(),
  })
}
const placed = placeAddedWithWarnings(DEFAULT_LAYOUT, store.plugins)
const layout = placed.layout
// 画面が見つけた warning をホストに知らせる（ホストが集めてログと AI に出す）: 置く所が並びに無くて置かなかったウィジェット（W016）と、見た目の台帳アセンブルが見つけた物（W046）と、UI マッピングで飛ばした物（W010）
const ui = assembleUiOf(store)
const screenWarnings = [...placed.warnings, ...ui.warnings]
client.reportWarnings([
  ...screenWarnings,
  ...shownLayout(withPageMenus(layout, ui.pageMenus), store.plugins, ui).warnings,
])
// 訳を読み込まなかった言語に変わったら読み直す。開いたときの言語では読み直さない（訳を読めなくても、読み直しを繰り返さない）
const openedIn = [lang, store.state.getState().lang]
client.connect(store, to => !openedIn.includes(to) && SPLIT_LANGS.includes(to))
// 窓を開いたときのアクション（窓の言語を、まだ選ばれていなければ設定に書くなど）を行う
store.startWindow()
// 画面の場所を URL と行き来させる（読み直しても同じ所が開き、ブラウザの戻る・進むで移動を戻る）
if (!panel) followLocation(store)
// 画面が頼んだら、ブラウザの印刷ダイアログで刷る
followPrint(store)
// キーやメニューのコピー・貼り付けを、ブラウザのクリップボードのイベントで行う
followClipboard(store)

createRoot(root).render(
  <StrictMode>
    <MatomezuProvider instance={store} layout={layout} warnings={screenWarnings}>
      <WindowRoot />
    </MatomezuProvider>
  </StrictMode>,
)

// layout を描いて止める（戻らない）。ビルトインプラグインだけでインスタンスを作る。開き方の案内はブックも設定も読まない。
// 起動エラーの画面は、保存した設定（利用者が選んだ言語とスキン。追加プラグインの物なら、ビルトインの物に落ちる）と、出す物を extra で渡す。
// どちらもアクションを常駐に渡さず、warning も知らせない
async function stopWith(
  at: HTMLElement,
  layout: LayoutDef,
  extra: Pick<StoreOptions, "settings" | "startupError" | "redeemCode" | "reloadWindow"> = {},
): Promise<never> {
  await drawStopped(at, layout, extra)
  return new Promise<never>(() => {})
}

// 常駐とつながない画面 layout を描く
async function drawStopped(
  at: HTMLElement,
  layout: LayoutDef,
  extra: Pick<StoreOptions, "settings" | "startupError" | "redeemCode" | "reloadWindow"> = {},
): Promise<Root> {
  const io = browserWindowIo()
  const stopped = createMatomezu({
    plugins: await builtinsOrEnglish(openedLang(BUILTIN_UI, extra.settings, io.lang), console.error),
    ...io,
    reloadWindow: reloadStoppedWindow,
    ...extra,
  })
  const drawn = createRoot(at)
  drawn.render(
    <StrictMode>
      <MatomezuProvider instance={stopped} layout={layout} warnings={[]}>
        <WindowRoot />
      </MatomezuProvider>
    </StrictMode>,
  )
  return drawn
}

// 言語 of の訳を入れたビルトインプラグインの並び。訳を読み込めなければ log に残し、訳の無い並び（文は英語で出る）
function builtinsOrEnglish(of: string, log: (text: string, e: unknown) => void): Promise<typeof BUILTIN_UI> {
  return builtinsIn(of).catch(e => {
    log(`the texts of the language ${of} could not be loaded:`, e)
    return BUILTIN_UI
  })
}

// 部品まで組む追加プラグイン（利用者が有効にした物）
function enabledOf(loaded: Loaded): AnyPluginUi[] {
  return (loaded.plugins as AnyPluginUi[]).filter(p => !loaded.disabled.includes(p.id))
}

// 取り込んだ追加プラグインを store に足し、組めない物を返す。
// 取り込んだ追加プラグインは、matomezu 本体の core/catalog.ts の型に入らないので、型では確かめず、台帳アセンブルで確かめる（見た目と、置いた UI マッピングも）。
// 読み込めないもの・台帳アセンブルで食い違うもの・UI マッピングが食い違うものが 1 つでもあれば、組めない物に入れる
// 利用者が有効にしていない追加プラグインは、名乗りと文言だけで組む（ホストのエンジンも同じ。設定の「プラグイン」に並べる）
function addPlugins(to: MatomezuInstance, loaded: Loaded): StartupCause[] {
  const offered = (loaded.plugins as AnyPluginUi[]).map(p => (loaded.disabled.includes(p.id) ? withoutUi(p) : p))
  const broken = pluginsNotAdded(loaded.failed, () =>
    to.use(offered, (builtin, added) => {
      const all = [...builtin, ...added]
      shownLayout(placeAdded(DEFAULT_LAYOUT, all), all, assembleUi(builtin, added))
    }),
  )
  // 依存先に書いていない追加プラグインの見た目を差し替えている物も組めない物に入れる（相手が入っていれば組めてしまうので、依存先だけで組んで確かめる）
  return [
    ...broken,
    ...undeclaredUi(BUILTIN_UI, loaded.plugins as AnyPluginUi[], loaded.closures)
      .filter(u => !broken.some(b => b.name === u.plugin))
      .map(u => ({ name: u.plugin, reason: u.reason })),
  ]
}

// プラグインのファイルと画像を、ホストクライアントから読む口
function filesHostsOf(client: HostClient): Pick<StoreOptions, "pluginFilesHost" | "assetsHost"> {
  return {
    pluginFilesHost: {
      image: (plugin, file) => client.readPluginImage(plugin, file),
      url: (plugin, path) => client.pluginFileUrl(plugin, path),
      read: (plugin, path) => client.readPluginFile(plugin, path),
    },
    assetsHost: {
      put: bytes => client.putAsset(bytes),
      url: id => client.assetUrl(id),
      pages: asset => client.assetPages(asset),
      type: id => client.assetType(id),
    },
  }
}

// 裏窓: ブックと設定とプラグインを読み（知らせにはつながらず、窓に数えられない）、名指されたページ 1 枚を描いて止める（戻らない）。
// アクションは行わない。追加プラグインを組めない・読めないときは、描けないと知らせる
async function drawWith(at: HTMLElement, shot: string): Promise<never> {
  const client = serverClient()
  const { request, lang } = await drawRequestOf(shot)
  try {
    const loaded = await client.loadToDraw()
    // 字は先に読まない（描き終えたと知らせるのは字を読み終えてからなので、読む物を増やさない）
    const io = browserWindowIo()
    // 利用者の窓の言語（常駐が知らせた物。無ければ裏窓のブラウザの言語）。設定で選んだ言語はこれより先
    const preferred = lang ? [lang] : io.lang
    // 訳を読めなければ、利用者の画面と違う言語の絵を渡さずに、描けないと知らせる（下の catch）
    const plugins = await builtinsIn(openedLang([...BUILTIN_UI, ...enabledOf(loaded)], loaded.settings, preferred))
    const store = createMatomezu({
      plugins,
      controlCenter: BUILTIN_CONTROL_CENTER,
      saved: loaded.saved,
      settings: loaded.settings,
      // 利用者の画面と同じ絵にするため、アクターは利用者（observe を渡さないので、行っても常駐には渡らない）
      actor: USER,
      ...filesHostsOf(client),
      drawRequest: request,
      ...io,
      lang: preferred,
    })
    const notAdded = addPlugins(store, loaded)
    if (notAdded.length > 0) {
      for (const { name, reason } of notAdded) console.error(`plugin ${name} is not added:`, reason)
      request.done({ error: "cannot-draw" })
    } else {
      const layout = onlyOpened(
        drawPageLayout(placeAdded(DEFAULT_LAYOUT, store.plugins)),
        store.plugins,
        assembleUiOf(store),
      )
      createRoot(at).render(
        <StrictMode>
          <MatomezuProvider instance={store} layout={layout} warnings={[]}>
            <WindowRoot />
          </MatomezuProvider>
        </StrictMode>,
      )
    }
  } catch (e) {
    console.error(e)
    request.done({ error: "cannot-draw" })
  }
  return new Promise<never>(() => {})
}
