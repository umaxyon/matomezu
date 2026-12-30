// ホストとブラウザに頼む口（HostCalls）: 作るときに渡した口（StoreOptions）へ渡すだけ（バックアップの設定の保存を並べて待つのは backup-wait.ts）。口が無ければ、それぞれの error を投げるか既定を返す。
// 状態は変えない。assetPages だけは、ホストに引けなければ窓が持つページから探すので、今の台帳とページを getter で受ける（use で台帳が替わるため）

import { NO_ASSET_URL, NO_PLUGIN_FILE_URL, pagesUsingAsset } from "../core/assets"
import type { CoreCatalog } from "../core/core-catalog"
import { type ErrorCode, fail, matomezuError, problem } from "../core/errors"
import { isHeld, type Pages } from "../core/folders"
import { NO_WIDE_SEARCH_HITS } from "../core/wide-search"
import { createBackupWait } from "./backup-wait"
import type { HostCalls } from "./instance"
import type { StoreOptions } from "./options"

// 口 host が在れば返し、無ければ code の error を投げる
const need = <T, C extends ErrorCode>(host: T | undefined, ...code: Parameters<typeof fail<C>>): T =>
  host ?? fail(...code)

export function hostCallsOf(
  options: StoreOptions,
  read: { catalog: () => CoreCatalog; pages: () => Pages },
): HostCalls {
  const backups = createBackupWait(() => need(options.backupHost, "E443"))
  return {
    search: query => options.search?.(query) ?? Promise.resolve(NO_WIDE_SEARCH_HITS),
    copyText: async text => await need(options.copyText, "E404")(text),
    downloadText: (name, text) => need(options.downloadText, "E431")(name, text),
    downloadFile: (name, file) => need(options.downloadFile, "E431")(name, file),
    readFile: async url => await need(options.readFile, "E449")(url),
    putAsset: async bytes => await need(options.assetsHost, "E416").put(bytes),
    assetUrl: id => options.assetsHost?.url(id) ?? NO_ASSET_URL,
    pluginFileUrl: (plugin, path) => options.pluginFilesHost?.url(plugin, path) ?? NO_PLUGIN_FILE_URL,
    readPluginImage: async (plugin, file) => options.pluginFilesHost?.image?.(plugin, file),
    readPluginFile: (plugin, path) =>
      options.pluginFilesHost?.read?.(plugin, path) ?? Promise.reject(matomezuError(problem("E423", { plugin, path }))),
    assetType: async id => await options.assetsHost?.type?.(id).catch(() => undefined),
    assetPages: async asset => {
      // 引けなくても、窓が持つページから探す（同じ物を見落とせば、新しいページを作るだけ）
      const found = await options.assetsHost?.pages?.(asset).catch(() => undefined)
      return found ?? pagesUsingAsset(read.catalog(), Object.values(read.pages()).filter(isHeld), asset)
    },
    command: options.command ?? "matomezu",
    purgeUnreadable: async id => await need(options.unreadableHost, "E406").purge(id),
    movedIfOff: async ids => await need(options.unreadableHost, "E406").movedIfOff(ids),
    uninstallPlugin: async id => await need(options.uninstallHost, "E426").uninstall(id),
    ifUninstalled: async id => await need(options.uninstallHost, "E426").ifUninstalled(id),
    stagePlugin: async source => await need(options.installHost, "E440").stage(source),
    installStaged: async (staged, id) => await need(options.installHost, "E440").install(staged, id),
    unstagePlugin: async staged => await need(options.installHost, "E440").unstage(staged),
    packCarryFile: async entry => await need(options.packCarryFile, "E466")(entry),
    pageUsers: async ids => await need(options.pageUsers, "E418")(ids),
    setWindowTitle: title => options.setWindowTitle?.(title),
    windowTitle: () => options.windowTitle?.() ?? "",
    openInNewTab: url => options.openInNewTab?.(url),
    fontsCss: options.fontsCss ?? "",
    preloadFont: family => options.preloadFont?.(family),
    log: (text, ...more) => (options.log ? options.log(text, ...more) : console.error(text, ...more)),
    answerMessage: async (id, answer) => await need(options.messageHost, "E414").answer(id, answer),
    permissionCall: async id => await need(options.permissionHost, "E459").call(id),
    answerPermission: async (id, answer) => await need(options.permissionHost, "E459").answer(id, answer),
    deniedCall: async id => await need(options.permissionHost, "E459").denied(id),
    dismissDenial: async id => await need(options.permissionHost, "E459").dismiss(id),
    askHosts: async request => await need(options.hostsHost, "E412").ask(request),
    browserCode: async () => await need(options.browsersHost, "E421").code(),
    browsersInUse: async () => await need(options.browsersHost, "E421").list(),
    revokeBrowser: async id => await need(options.browsersHost, "E421").revoke(id),
    redeemCode: async code => (options.redeemCode ? await options.redeemCode(code) : false),
    inPane: () => options.paneHost !== undefined,
    paneSending: () => options.paneHost?.sending() ?? "ready",
    watchPaneSending: listener => options.paneHost?.watch(listener) ?? (() => {}),
    openUsualBrowser: async () => await need(options.paneHost, "E471").openUsualBrowser(),
    canRedeemCode: () => options.redeemCode !== undefined,
    checkUpdate: async () => await need(options.updateHost, "E409").check(),
    runUpdate: async () => await need(options.updateHost, "E409").run(),
    updateLog: async () => await need(options.updateHost, "E409").log(),
    backups: async () => await backups.list(),
    takeBackup: async () => await backups.take(),
    configureBackups: async settings => await backups.configure(settings),
    restoreBackup: async name => await need(options.backupHost, "E443").restore(name),
    developerLog: async (epoch, after) => await need(options.developerLogHost, "E464").read(epoch, after),
    clearDeveloperLog: async () => await need(options.developerLogHost, "E464").clear(),
    watchDeveloperLog: told => need(options.developerLogHost, "E464").watch(told),
    exportArchive: async (subject, id, watch) => await need(options.archiveHost, "E445").export(subject, id, watch),
    previewArchive: async (file, edits, watch) => await need(options.archiveHost, "E445").preview(file, edits, watch),
    importArchive: async (file, edits, replace, watch) =>
      await need(options.archiveHost, "E445").import(file, edits, replace, watch),
    reloadWindow: () => options.reloadWindow?.(),
  }
}
