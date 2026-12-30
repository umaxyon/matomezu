// 画面の状態の store（1 つ）。状態を変えるのは、ここの名前付きの操作と、ここがインスタンスごとに作る部品（perform・commands/run・receive・local-writes・history-steps・unseen・held-contents・screen-actions）だけ。
// 画面には読む口（state）と操作（actions）だけを渡し、setState は渡さない。計算は core の純粋な関数に任せる

import { createStore } from "zustand/vanilla"
import { isVisitor, USER } from "../core/actor"
import { addressOf, keepPlace, placeAt } from "../core/address"
import type { CoreCatalog } from "../core/core-catalog"
import { NO_CONTROL_CENTER } from "../core/def/action"
import { fail, matomezuError, type Problem, problem } from "../core/errors"
import { deepFreeze } from "../core/freeze"
import { detectLang, type Lang } from "../core/i18n/i18n"
import { sameData } from "../core/same"
import { langOf, restoreSettings, type Settings } from "../core/settings"
import { NO_UNFINISHED, type UnfinishedOn, unfinishedKey } from "../core/unfinished"
import { NO_SCREEN_DEF, screenOfStage, stageIn } from "../core/window"
import { type Actions, warnOnce } from "./actions"
import { createClipboardWait } from "./clipboard-wait"
import { type Defs, pickerButtonShown } from "./commands"
import { createCommandRuns } from "./commands/run"
import { NO_DIALOG_PREVIEW, NO_STAGE, type OpenedPlace } from "./dialogs"
import { createHeavyWait } from "./heavy-wait"
import { createHeldContents } from "./held-contents"
import { createHistorySteps } from "./history-steps"
import { hostCallsOf } from "./host-calls"
import type { MatomezuInstance } from "./instance"
import { createLibraryRows } from "./library-rows"
import { createLocalWrites } from "./local-writes"
import type { StoreOptions } from "./options"
import { createPerform } from "./perform"
import { type OpenedPicker, pickerStays } from "./picker"
import { assemble, type Plugin } from "./plugin"
import {
  locatedPluginValues,
  type PluginPlace,
  type PluginValues,
  placedOf,
  pluginPlaceById,
  pluginValueOf,
  pushingIds,
  withPluginValueIn,
} from "./plugin-state"
import { createReceive } from "./receive"
import { screenActionsOf } from "./screen-actions"
import { createSentWait } from "./sent-wait"
import { booksAndTrashMaker, initialState, type MatomezuState, type ReadonlyStore } from "./state"
import { createUnseenChanges } from "./unseen"

function startLang(catalog: CoreCatalog, lang: Lang | readonly string[] = []): Lang {
  return detectLang(typeof lang === "string" ? [lang] : lang, catalog.langTags)
}

export function createMatomezuInstance<const Ps extends readonly Plugin[]>(
  options: StoreOptions<Ps>,
): MatomezuInstance<Ps> {
  const { plugins } = options
  const added = options.added ?? []
  const actor = options.actor ?? USER
  let defs: Defs = { ...assemble(plugins, added, options.controlCenter ?? NO_CONTROL_CENTER, options.autoSkin), actor }
  // 状態 state で、開いている右プレスメニュー picker がまだ開いていられるか
  const stays = (state: MatomezuState, picker: OpenedPicker): boolean =>
    pickerStays(defs.catalog.core, state, picker, pickerButtonShown(defs, state))
  let catalog = defs.catalog.core
  // 設定の言語の項目が選んでいないときの言語
  let fallback = startLang(catalog, options.lang)
  // 設定 settings のときの言語
  const langNow = (settings: Settings) => langOf(catalog, settings, fallback)
  const booksAndTrashOf = booksAndTrashMaker()
  // 書きかけ置き場（鍵 → 書きかけと、まだ書いているかと、読み直す前の窓から運ばれた物か）。打つたびに描き直さないよう、store の値の外に持つ
  const ALWAYS = () => true
  const unfinished = new Map(
    (options.unfinished ?? []).map(u => [unfinishedKey(u), { held: u, written: ALWAYS, carried: true }]),
  )
  // 鍵 key の書きかけ。もう書いていない物は、見たときに外す
  const unfinishedAt = (key: string) => {
    const there = unfinished.get(key)
    if (there && !there.written()) unfinished.delete(key)
    return unfinished.get(key)
  }
  // 最後に読んだ書庫の行（library-rows.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const rows = createLibraryRows({ catalog: () => catalog, options })
  const savedSettings = restoreSettings(options.settings)
  const initial =
    options.initial ?? initialState(booksAndTrashOf, catalog, rows.load(), savedSettings, langNow(savedSettings))
  const visitorWindow = isVisitor(actor)
  // この窓に開くスクリーンの定義か（ビジターの窓は、定義に shownToVisitors を書いたスクリーンだけ）
  const screenHere = (def: string) => !visitorWindow || catalog.screens.get(def)?.shownToVisitors === true
  const newId = options.newId ?? (() => crypto.randomUUID())
  // 画面の履歴の段に振る、この窓で始めた順の番号（HistoryStep.seq）
  let lastSeq = 0
  const nextSeq = () => ++lastSeq
  // 状態は書き換えさせない（前の状態と変わらない所を共有しているので、その場で書き換えると前の状態まで変わる）。入れるたびに変わった所を凍らせる
  const store = createStore<MatomezuState>()(() => deepFreeze(initial))
  store.subscribe(deepFreeze)
  // 外に渡す購読の口。1 回のコマンドの間（together）に何度書いても、購読には終えたあとに 1 回だけ知らせる（前の値は、始める前の値）。
  // 途中の、半分だけ変わった状態を画面やホストに知らせず、書くたびに画面中の物が計算し直さないため。読む値（getState）は、書いた分を重ねた今の値
  const listeners = new Set<(now: MatomezuState, was: MatomezuState) => void>()
  let before: MatomezuState | null = null // まとめている間だけ: 始める前の値
  store.subscribe((now, was) => {
    if (before === null) for (const l of listeners) l(now, was)
  })
  const together = (fn: () => boolean): boolean => {
    if (before !== null) return fn()
    const was = getState()
    before = was
    try {
      return fn()
    } finally {
      before = null
      const now = getState()
      if (now !== was) for (const l of listeners) l(now, was)
    }
  }
  const state: ReadonlyStore = {
    ...store,
    subscribe: l => {
      const listener = (now: MatomezuState, was: MatomezuState) => l(now, was)
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  // ステージで開いている物・書庫の表・プラグイン状態（書庫アピアランスが見せているフォルダの材料）が替わったら、まだ見ていない画面の履歴の段が見えたかを確かめ直す（下で作る checkSeen）
  state.subscribe((now, was) => {
    if (
      now.window !== was.window ||
      now.books !== was.books ||
      now.folders !== was.folders ||
      now.pluginValues !== was.pluginValues
    )
      checkSeen()
  })
  const { getState, setState } = store
  // 中身を持つ物を待つ所と、窓が中身を持つステージエントリ（held-contents.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const { heldEntries, actions: heldActions } = createHeldContents({
    catalog: () => catalog,
    getState,
    setState,
    subscribe: state.subscribe,
  })
  // 窓の中だけに溜めるアクションバルク（local-writes.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const local = createLocalWrites({ getState, setState, defs: () => defs, visitorWindow, newId, options })
  const { localOnly } = local
  // 先に行わずに送ったアクションの答えを待つ所（sent-wait.ts）
  const sent = createSentWait({
    runCommand: (stage, id, ...args) => runCommand(stage, id, ...args),
    changed: () => showBusy(),
  })
  // 時間のかかる計算を、処理中の表示を描いてから行う所（heavy-wait.ts）
  const heavy = createHeavyWait({ changed: () => showBusy(), options })
  const showBusy = () => {
    const busy = heavy.busy() || sent.waiting()
    if (busy !== getState().busy) setState({ busy })
  }
  // 画面の履歴の段とアクションバルク（history-steps.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const {
    openStep,
    opened,
    closeStep,
    record,
    recordLibrary,
    joinBulk,
    sendAlone,
    continueStep,
    moveHistory,
    dropHistory,
  } = createHistorySteps({
    getState,
    setState,
    catalog: () => catalog,
    observe: local.observe,
    nextSeq,
    dropHeld: sent.dropHeld,
    localOnly,
  })
  // まだ見ていない、AI とほかの窓の変更（unseen.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const {
    checkSeen,
    dropOverwritten,
    addForeign,
    reset: resetUnseen,
  } = createUnseenChanges({
    getState,
    setState,
    catalog: () => catalog,
    storeCatalog: () => defs.catalog.store,
    nextSeq,
    options,
  })
  // 状態の差分を入れる（何も変わらなければ知らせない）。開いたステージが無くなったダイアログと右クリックのメニューは閉じ、そのステージごとのプラグイン状態は消す。
  // 右プレスメニューは、どの差分でも、開けなくなった・見せていた物が替わったなら閉じる（右プレスボタンの when は何を読むか決まっていない）
  const commit = (next: Partial<MatomezuState>) => {
    if (Object.keys(next).length === 0) return
    const { dialog, contextMenu, picker } = getState()
    const stages = next.window?.screens.flatMap(s => s.stages?.stages ?? [])
    // 開いたステージ（ステージを持たずに開いたダイアログは、開いたスクリーン）が無くなったか
    const screensNow = next.window?.screens
    const gone = (opened: OpenedPlace | null) => {
      if (opened === null) return false
      if (opened.stage !== NO_STAGE) return stages !== undefined && !stages.some(s => s.id === opened.stage)
      return screensNow !== undefined && !screensNow.some(s => s.id === opened.screen)
    }
    const values = next.pluginValues ?? getState().pluginValues
    const kept = stages && Object.keys(values.stages).filter(id => stages.some(s => s.id === id))
    // 閉じたスクリーンのプラグイン状態も消す
    const opened = next.window?.screens
    const keptScreens = opened && Object.keys(values.screens).filter(id => opened.some(s => s.id === id))
    const fewer =
      (kept !== undefined && kept.length < Object.keys(values.stages).length) ||
      (keptScreens !== undefined && keptScreens.length < Object.keys(values.screens).length)
    setState({
      ...next,
      ...(gone(dialog) ? { dialog: null } : {}),
      ...(gone(contextMenu) ? { contextMenu: null } : {}),
      ...(picker && !("picker" in next) && !stays({ ...getState(), ...next }, picker) ? { picker: null } : {}),
      ...(fewer
        ? {
            pluginValues: {
              ...values,
              stages: kept ? Object.fromEntries(kept.map(id => [id, values.stages[id] ?? {}])) : values.stages,
              screens: keptScreens
                ? Object.fromEntries(keptScreens.map(id => [id, values.screens[id] ?? {}]))
                : values.screens,
            },
          }
        : {}),
    })
  }
  // 今の画面の場所（画面の場所に入れるプラグイン状態の値も）
  const addressNow = () => {
    const { window, pluginValues } = getState()
    const placed = defs.catalog.store.pluginStates
    return addressOf(
      window,
      stage => placedOf(placed, "stage", pluginValues.stages[stage]),
      placedOf(placed, "window", pluginValues.window),
      screen => placedOf(placed, "screen", pluginValues.screens[screen]),
    )
  }
  // ステージ stage が窓のどれかのブックスクリーンにあるか
  const inWindow = (stage: string) => stageIn(getState().window, stage) !== undefined
  // 場所 at（ステージか、ステージを持たないスクリーン）から開く、ダイアログ・右クリックのメニューの開いた場所: ステージからなら、そのステージと、それを並べているスクリーン。
  // スクリーンからなら、ステージは持たない。at が窓に無ければ undefined
  const placeOpenedFrom = (at: string): OpenedPlace | undefined => {
    const win = getState().window
    const screen = screenOfStage(win, at)?.id ?? win.screens.find(s => s.id === at)?.id
    return screen === undefined ? undefined : { stage: inWindow(at) ? at : NO_STAGE, screen }
  }
  let toasts = 0 // トーストの id の番号（出すたびに 1 つ進める）
  // クリップボードを使うコマンドが、続くブラウザのクリップボードのイベントを待つ所（clipboard-wait.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const {
    wait,
    runWaiting,
    clipboardUseOf,
    clipboardFor,
    clipboardEvent,
    copyInEvent,
    receivePastedFiles,
    receivePastedClip,
  } = createClipboardWait({
    storeCatalog: () => defs.catalog.store,
    coreCatalog: () => defs.catalog.core,
    runCommand: (stage, id, ...args) => runCommand(stage, id, ...args),
    runHeld: heavy.runHeld,
    setWindowClip: windowClip => setState({ windowClip }),
    options,
  })
  // プラグイン状態の宣言 id の値を value にした値の組 values（plugin-state.ts の withPluginValueIn。今の台帳の宣言と今の窓で決める）
  const withPluginValue = (values: PluginValues, id: string, at: PluginPlace, value: unknown): PluginValues =>
    withPluginValueIn(defs.catalog.store.pluginStates, getState().window, values, id, at, value)
  // プラグイン状態の値を next にする（右プレスメニューを開けなくなった・見せていた物が替わったなら閉じる: store/picker.ts）
  const writePluginValues = (next: PluginValues) => {
    const { picker } = getState()
    const closes = picker && !stays({ ...getState(), pluginValues: next }, picker)
    setState({ pluginValues: next, ...(closes ? { picker: null } : {}) })
  }
  const setPluginStates = (changes: readonly (readonly [id: string, at: PluginPlace, value: unknown])[]) => {
    const now = getState().pluginValues
    const next = changes.reduce((v, [id, at, value]) => withPluginValue(v, id, at, value), now)
    if (next !== now) writePluginValues(next)
  }
  const setPluginState = (id: string, at: PluginPlace, value: unknown) => setPluginStates([[id, at, value]])
  const setPluginStateById = (
    id: string,
    value: unknown,
    caller: { screen?: string; screenDef?: string; stage?: string; ifNow?: { value: unknown } },
  ): boolean => {
    const at = pluginPlaceById(defs.catalog.store.pluginStates, getState().window, id, value, caller)
    if (at === null) return false
    const def = defs.catalog.store.pluginStates.get(id)
    if (caller.ifNow !== undefined && def !== undefined) {
      const now = pluginValueOf(getState().pluginValues, at, def) ?? def.default
      if (!sameData(now, caller.ifNow.value)) return false
    }
    setPluginState(id, at, value)
    return true
  }
  // コマンドの実行（commands/run.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const { runCommand, command, pressKey, keysNow } = createCommandRuns({
    getState,
    together,
    defs: () => defs,
    actions: () => actions,
    history: { openStep, closeStep },
    sent,
    holdHeavy: heavy.hold,
    clipboard: { wait, runWaiting, clipboardUseOf, clipboardFor, copyInEvent },
    withPluginValue,
    writePluginValues,
    options,
  })
  // アクションの実行（perform.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const performs = createPerform({
    getState,
    commit,
    defs: () => defs,
    langNow,
    booksAndTrashOf,
    newId,
    localOnly,
    withRecordsOf: heldActions.withRecordsOf,
    keepRecords: (records, dropped) => {
      const release = heldActions.holdRecords(records)
      local.keep(() => {
        release()
        dropped()
      })
    },
    history: { openStep, opened, record, recordLibrary, joinBulk, sendAlone },
    dropOverwritten,
    countSent: sent.count,
    runWaiting,
    warn: message => warnOnce(getState(), actions, message),
    options,
  })
  // スクリーン・ステージ・見え方・道具を変える操作（screen-actions.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const screenActions = screenActionsOf({
    defs: () => defs,
    getState,
    setState,
    commit,
    inWindow,
    placeOpenedFrom,
    screenHere,
    visitorWindow,
  })
  const actions: Actions = {
    ...performs,
    command,
    pressKey,
    openDialog: (at, id, ...args) => {
      if (!defs.catalog.store.dialogs.has(id)) fail("E108", { id })
      const place = placeOpenedFrom(at)
      if (place)
        setState({ dialog: { id, ...place, args: args[0], submitted: 0, held: [], preview: NO_DIALOG_PREVIEW } })
    },
    closeDialog: () => {
      if (getState().dialog?.held.length === 0) setState({ dialog: null })
    },
    holdDialog: () => {
      const { dialog } = getState()
      if (!dialog) return () => {}
      const mine = {}
      setState({ dialog: { ...dialog, held: [...dialog.held, mine] } })
      return () => {
        const now = getState().dialog
        if (now?.held.includes(mine)) setState({ dialog: { ...now, held: now.held.filter(h => h !== mine) } })
      }
    },
    previewDialog: preview => {
      const { dialog } = getState()
      if (dialog && (dialog.preview !== NO_DIALOG_PREVIEW || preview !== NO_DIALOG_PREVIEW))
        setState({ dialog: { ...dialog, preview } })
    },
    submitDialog: () => {
      const { dialog } = getState()
      if (dialog) setState({ dialog: { ...dialog, submitted: dialog.submitted + 1 } })
    },
    // 右クリックのメニューと右プレスメニューは同時に開かない（開くと、右プレスメニューを閉じる）
    openContextMenu: (from, id, target, at, opens = "down") => {
      const place = placeOpenedFrom(from)
      if (!place) return
      commit({ contextMenu: { id, ...place, target, at, opens }, ...(getState().picker ? { picker: null } : {}) })
    },
    closeContextMenu: () => {
      if (getState().contextMenu) setState({ contextMenu: null })
    },
    showToast: toast => {
      const id = `toast-${++toasts}`
      setState({ toasts: [...getState().toasts, { ...toast, id }] })
      return id
    },
    dismissToast: id => {
      const { toasts: now } = getState()
      if (now.some(t => t.id === id)) setState({ toasts: now.filter(t => t.id !== id) })
    },
    ...heldActions,
    ...screenActions,
    receivePastedFiles,
    receivePastedClip,
    continueStep,
    moveHistory,
    dropHistory,
  }
  // 常駐から読み直した値を入れる所（receive.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const received = createReceive({
    getState,
    setState,
    commit,
    together,
    catalog: () => catalog,
    langNow,
    booksAndTrashOf,
    rows,
    local,
    closeStep,
    unseen: { addForeign, checkSeen },
  })
  const instance: MatomezuInstance<Ps> = {
    ...defs,
    actor,
    plugins: [...plugins, ...added] as readonly Plugin[] as Ps,
    added,
    state,
    actions,
    ...received,
    windowOnly: () => getState().windowOnly,
    checkSeen,
    heldEntries,
    clipboardEvent,
    ...hostCallsOf(options, { catalog: () => catalog, pages: () => getState().pages }),
    ...(options.startupError ? { startupError: options.startupError } : {}),
    ...(options.drawRequest ? { drawRequest: options.drawRequest } : {}),
    ...(options.unreadableNotice ? { unreadableNotice: options.unreadableNotice } : {}),
    address: () => addressNow(),
    locate: named => {
      // この窓に開かないスクリーンは、画面の場所が名指しても開かない
      const shown = named.screens.filter(s => s.def === NO_SCREEN_DEF || screenHere(s.def))
      const address =
        shown.length === named.screens.length
          ? named
          : { ...named, screens: shown, order: named.order.filter(id => shown.some(s => s.id === id)) }
      const now = getState()
      if (sameData(addressNow(), address)) {
        const kept = keepPlace(now.window)
        if (kept !== now.window) commit({ window: kept })
        return
      }
      const win = placeAt(catalog, { pages: now.pages, folders: now.folders }, now.window, address)
      const pluginValues = locatedPluginValues(defs.catalog.store.pluginStates, win, address, now.pluginValues)
      commit({
        ...(win === now.window ? {} : { window: win }),
        ...(sameData(pluginValues, now.pluginValues) ? {} : { pluginValues }),
      })
    },
    setPluginState,
    setPluginStateById,
    setPluginStates,
    pushing: () => pushingIds(defs.catalog.store.pluginStates),
    setEditLock: (key, lock) => {
      const { [key]: now, ...rest } = getState().editLocks
      if (!lock) {
        if (now) setState({ editLocks: rest })
      } else if (!now || !sameData(now, lock)) setState({ editLocks: { ...rest, [key]: lock } })
    },
    setTending: (key, ids) => {
      const { [key]: now, ...rest } = getState().tending
      if (ids.length === 0) {
        if (now) setState({ tending: rest })
      } else if (!now || !sameData(now, ids)) setState({ tending: { ...rest, [key]: ids } })
    },
    startWindow: () => {
      const perform = actions.perform as (id: string, args: unknown) => unknown
      const opened = { lang: getState().lang }
      for (const a of catalog.actions.values()) {
        const args = a.runsAtWindowStart?.(opened, catalog)
        if (args != null) perform(a.id, args)
      }
    },
    setStaleBuild: staleBuild => setState({ staleBuild }),
    setUpdateStatus: updateStatus => setState({ updateStatus }),
    setHostStatus: hostStatus => setState({ hostStatus }),
    setAiPrograms: aiPrograms => setState({ aiPrograms }),
    setHostPeers: hostPeers => setState({ hostPeers }),
    setHostPlugins: hostPlugins => setState({ hostPlugins }),
    setPickerMenu: pickerMenu => {
      const now = getState()
      if (pickerMenu.length === now.pickerMenu.length && pickerMenu.every((c, i) => c === now.pickerMenu[i])) return
      const { picker } = now
      const closes = picker && !stays({ ...now, pickerMenu }, picker)
      setState({ pickerMenu, ...(closes ? { picker: null } : {}) })
    },
    addStoppedPlugins: plugins => {
      const { stoppedPlugins } = getState()
      if (plugins.every(p => stoppedPlugins.has(p))) return
      setState({ stoppedPlugins: new Set([...stoppedPlugins, ...plugins]) })
    },
    setPendingMessages: pendingMessages => setState({ pendingMessages }),
    setPermissionAsks: permissionAsks => setState({ permissionAsks }),
    setToolDenials: toolDenials => setState({ toolDenials }),
    unfinished: key => unfinishedAt(key)?.held ?? NO_UNFINISHED,
    unfinishedToRestore: key => {
      const there = unfinishedAt(key)
      return there?.carried ? there.held : NO_UNFINISHED
    },
    holdUnfinished: (held, written = ALWAYS) => {
      unfinished.set(unfinishedKey(held), { held, written, carried: false })
    },
    dropUnfinished: key => {
      unfinished.delete(key)
    },
    unfinishedToCarry: () => {
      const { pages, books, trash, records } = getState()
      const there = (on: UnfinishedOn | undefined) =>
        on === undefined ||
        ("page" in on && pages[on.page] !== undefined) ||
        ("book" in on && (books[on.book] !== undefined || trash[on.book] !== undefined)) ||
        ("record" in on && records[on.record.kind]?.[on.record.id] !== undefined)
      const owners = new Set(instance.plugins.map(p => p.id))
      return [...unfinished.keys()].flatMap(key => {
        const held = unfinishedAt(key)?.held
        return held && owners.has(held.plugin) && there(held.on) ? [held] : []
      })
    },
    setOffline: offline => {
      if (getState().offline !== offline) setState({ offline })
    },
    setCanGoBack: can => {
      if (getState().canGoBack !== can) setState({ canGoBack: can })
    },
    setLastWindow: last => {
      if (getState().lastWindow !== last) setState({ lastWindow: last })
    },
    keys: () => keysNow(),
    use: (more, check) => {
      const failed: Problem[] = []
      let used: Plugin[] = []
      let next = assemble(plugins, added, options.controlCenter ?? NO_CONTROL_CENTER, options.autoSkin)
      for (const p of more) {
        try {
          const tried = assemble(
            plugins,
            [...added, ...used, p],
            options.controlCenter ?? NO_CONTROL_CENTER,
            options.autoSkin,
          )
          check?.(plugins, [...added, ...used, p])
          used = [...used, p]
          next = tried
        } catch (error) {
          failed.push(problem("E318", { plugin: p.id, reason: error instanceof Error ? error.message : String(error) }))
        }
      }
      if (failed.length > 0) throw matomezuError(problem("E317", { count: failed.length }), failed)
      // 開いていたスクリーンは、組み直したあとに同じ場所へ当てはめ直す
      const at = addressNow()
      defs = { ...next, actor }
      catalog = next.catalog.core
      fallback = startLang(catalog, options.lang)
      Object.assign(instance, next, { plugins: [...plugins, ...added, ...used], added: [...added, ...used] })
      resetUnseen()
      const { settings } = getState()
      setState(initialState(booksAndTrashOf, catalog, rows.load(), settings, langNow(settings)), true)
      instance.locate(at)
    },
  }
  return instance
}
