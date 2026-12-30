// コマンドの実行: コマンドを 1 回の書き込みとして行い（Actions の command）、キーから引いて行う（pressKey）。
// インスタンスごとに 1 つ作る（createMatomezuInstance）。組み直しで差し替わる機能台帳は、呼ぶたびに getter から読む

import type { CommandId } from "../../core/catalog"
import { type PluginStateDef, stateRead, storedOf } from "../../core/def/plugin-state"
import { fail } from "../../core/errors"
import { keyChangesOf, type Settings } from "../../core/settings"
import { latestScreenOf, stageIn } from "../../core/window"
import { type Actions, boundActions, KEY_WAITS, windowActionsOf } from "../actions"
import type { createClipboardWait } from "../clipboard-wait"
import type { createHistorySteps } from "../history-steps"
import { findKey, type KeyTable, keyScopes, keyTable, keyTargetOf } from "../keys"
import type { StoreOptions } from "../options"
import { ownedPluginState, type PluginPlace, type PluginValues, placeOf, pluginValueOf } from "../plugin-state"
import type { SentWait } from "../sent-wait"
import type { MatomezuState } from "../state"
import {
  type CommandActions,
  calledScreenIdOf,
  givenActions,
  givenDefs,
  givenScreenResets,
  givenScreenWrites,
  givenWindowReads,
  type ResetPluginStateAt,
  type UpdatePluginStateAt,
} from "./def"
import { called, commandOwner, type Defs, isEnabled } from "./index"

type CommandRun = (ctx: unknown, actions: CommandActions, args: never) => void

export function createCommandRuns(deps: {
  getState: () => MatomezuState
  together: (fn: () => boolean) => boolean // 中で何度書いても、購読には 1 回で知らせる
  defs: () => Defs
  actions: () => Actions // インスタンスの操作の全部（コマンドに、呼ばれた場所に向けて渡す）
  history: Pick<ReturnType<typeof createHistorySteps>, "openStep" | "closeStep">
  sent: Pick<SentWait, "waiting" | "hold" | "dropHeld">
  holdHeavy: (run: () => void) => void // 時間のかかる計算を、画面が描いてから行う（heavy-wait.ts）
  clipboard: Pick<
    ReturnType<typeof createClipboardWait>,
    "wait" | "runWaiting" | "clipboardUseOf" | "clipboardFor" | "copyInEvent"
  >
  withPluginValue: (values: PluginValues, id: string, at: PluginPlace, value: unknown) => PluginValues
  writePluginValues: (next: PluginValues) => void
  options: Pick<StoreOptions, "clipboardEventOf">
}): Pick<Actions, "command" | "pressKey"> & {
  runCommand: (stage: string, id: CommandId, ...args: unknown[]) => boolean // 待たせた物を行ったり捨てたりせずに、その場で行う
  keysNow: () => KeyTable // 今の設定のキーバインドの表
} {
  const { getState, together, defs, actions, sent, withPluginValue, writePluginValues, options } = deps
  const { openStep, closeStep } = deps.history
  const { wait, runWaiting, clipboardUseOf, clipboardFor, copyInEvent } = deps.clipboard
  // キーバインドの表（利用者の変更か機能台帳が変わったときだけ作り直す）
  let keyCache: { settings: Settings; defs: Defs; table: KeyTable } | null = null
  const keysFor = (settings: Settings): KeyTable => {
    const now = defs()
    if (keyCache?.settings !== settings || keyCache.defs !== now) {
      const table = keyTable([...now.catalog.store.keys.values()], keyChangesOf(now.catalog.core, settings))
      keyCache = { settings, defs: now, table }
    }
    return keyCache.table
  }
  // 行っている最中のコマンドの、まだ store に書いていないプラグイン状態を書く関数（外から内の順。run の中から command で呼んだコマンドは、外のコマンドの 1 回の中として行う。
  // 呼ぶ前に外の分を書き、内が外の書いた値を読めて、外が後から内の値を古い値で上書きしないようにする。知らせは together で 1 回）
  const runs: (() => void)[] = []
  // コマンドを行う（command の中身。クリップボードのイベントの中でも呼ぶ）
  const runCommand = (stage: string, id: CommandId, ...args: unknown[]): boolean => runAs(null, stage, id, args)
  // heavy は、コマンドの run の代わりに行う、待たせていた計算（runHeavy。無ければ null）
  const runAs = (heavy: CommandRun | null, stage: string, id: CommandId, args: unknown[]): boolean =>
    together(() => {
      // continueStep で続けている画面の履歴の段は、このコマンドが行うアクションを足すまで閉じない。run の中から呼んだコマンドは、外のコマンドの画面の履歴の段に入れる
      if (runs.length === 0 && !openStep()?.continued) closeStep()
      const state = getState()
      const call = called(defs(), state, stage, id)
      if (!call || !isEnabled(defs(), state, stage, id, args[0])) return false
      const owner = commandOwner(id)
      // 1 回のコマンドで複数の値を書いても、store には 1 回で書く（途中の、片方だけ変わった状態を知らせない）。読む値は、書いた分を重ねたもの
      const pending: [string, PluginPlace, unknown][] = []
      const working = () =>
        pending.reduce((v, [id, st, value]) => withPluginValue(v, id, st, value), getState().pluginValues)
      // 呼ばれた場所の、宣言 stateDef の値を next にする（undefined なら消す）
      const writeHere = (
        stateDef: PluginStateDef<unknown>,
        next: (own: PluginStateDef<unknown>, at: PluginPlace) => unknown,
      ) => {
        const own = ownedPluginState(owner, stateDef)
        // スクリーンごとの宣言は、呼ばれた場所のスクリーンの値
        const at = placeOf(own.scope, { stage, screen: calledScreenIdOf(call.ctx) })
        const value = next(own, at)
        withPluginValue(working(), own.id, at, value) // 書く前に、範囲と形を確かめる
        pending.push([own.id, at, value])
      }
      const updatePluginState: CommandActions["updatePluginState"] = (stateDef, change, at) => {
        if (at === undefined)
          return writeHere(stateDef, (own, place) =>
            storedOf(change(stateRead(stateDef, pluginValueOf(working(), place, own)))),
          )
        const screen = latestScreenOf(getState().window, at.screenDef)
        if (screen !== null) updatePluginStateAt(screen, stateDef, change)
      }
      const resetPluginState = (stateDef: PluginStateDef<unknown>) => writeHere(stateDef, () => undefined)
      // ほかの場所 to（スクリーンごとの宣言ならスクリーン、ステージごとの宣言ならステージ）の宣言の値（base のコマンドだけが updatePluginStateAtOf で使う）
      const updatePluginStateAt: UpdatePluginStateAt = (to, stateDef, change) => {
        const own = ownedPluginState(owner, stateDef)
        // 渡した場所に書くのはスクリーンごとかステージごとの宣言だけ（窓の範囲の宣言を、渡した場所に書くと読み違えるため）
        if (own.scope === "window") fail("E124", { id: own.id, scope: own.scope, need: "use updatePluginState" })
        // 渡した id が宣言の範囲の場所（開いているスクリーンか、窓に在るステージ）でなければ、黙って書かずに落とす
        const win = getState().window
        const placed = own.scope === "screen" ? win.screens.some(s => s.id === to) : stageIn(win, to) !== undefined
        if (!placed) fail("E124", { id: own.id, scope: own.scope, need: `give an open ${own.scope}` })
        const at = to
        const next = storedOf(change(stateRead(stateDef, pluginValueOf(working(), at, own))))
        withPluginValue(working(), own.id, at, next)
        pending.push([own.id, at, next])
      }
      // ほかのスクリーン screen の、スクリーンごとの宣言の値を消す（base のコマンドだけが resetPluginStateAtOf で使う）
      const resetPluginStateAt: ResetPluginStateAt = (screen, stateDef) => {
        const own = ownedPluginState(owner, stateDef)
        if (own.scope !== "screen") fail("E124", { id: own.id, scope: own.scope, need: "use resetPluginState" })
        const at = placeOf(own.scope, { stage, screen })
        withPluginValue(working(), own.id, at, undefined)
        pending.push([own.id, at, undefined])
      }
      const run = heavy ?? (call.def.run as CommandRun)
      // 呼ばれた場所（ステージか、スクリーン）に向けた操作
      const given: CommandActions = {
        ...windowActionsOf(actions()),
        ...boundActions(actions(), stage),
        updatePluginState,
        resetPluginState,
        clipboard: clipboardFor(stage, id, owner),
        runHeavy: (_, later) => deps.holdHeavy(() => void runAs(later as CommandRun, stage, id, args)),
      }
      givenActions.set(given, actions())
      givenScreenWrites.set(given, updatePluginStateAt)
      givenScreenResets.set(given, resetPluginStateAt)
      givenWindowReads.set(given, () => getState().window)
      givenDefs.set(given, defs())
      const flush = () => {
        if (pending.length === 0) return
        const now = getState().pluginValues
        const next = working()
        pending.length = 0
        if (next !== now) writePluginValues(next)
      }
      runs.push(flush)
      try {
        run(call.ctx, given, args[0] as never)
      } finally {
        runs.pop()
      }
      flush()
      return true
    })
  // 1 回のコマンドの書き込みは、購読に 1 回で知らせる（together）
  const command: Actions["command"] = (stage, id, ...args) => {
    // run の中から呼んだコマンドは、外のコマンドの 1 回の中としてその場で行う（待たせた物を行ったり捨てたりしない）
    const outer = runs.at(-1)
    if (outer) {
      outer()
      return runCommand(stage, id, ...args)
    }
    runWaiting()
    // 送ったアクションの答えを待つなら、並べて行ったことにする（キーは次の範囲へ流さない）。押せるかは行う時に見る。もう並べていれば、捨てる
    if (sent.waiting() && defs().catalog.store.commands.get(id)?.whileSent === "waits") {
      if (!called(defs(), getState(), stage, id)) return false
      sent.hold({ stage, id, args })
      return true
    }
    sent.dropHeld()
    // メニューなどから呼んだ copy・cut: ブラウザに copy のイベントを起こしてもらい、その中で行う（起きなければ、イベントの外で下で行う）
    const ran = copyInEvent(stage, id, args, () => {
      const state = getState()
      return called(defs(), state, stage, id) !== null && isEnabled(defs(), state, stage, id, args[0])
    })
    if (ran !== undefined) return ran
    return runCommand(stage, id, ...args)
  }
  return {
    runCommand,
    keysNow: () => keysFor(getState().settings),
    command,
    pressKey: (key, scopes, reach) => {
      const { settings, staleBuild } = getState()
      if (staleBuild) return false // 読み込み直すのを待つ間は、どのキーも効かせない
      const table = keysFor(settings)
      const { stage, open, shown } = keyTargetOf(getState(), defs().catalog.core)
      for (const scope of keyScopes(open, scopes, shown, reach)) {
        const hit = findKey(table, scope, key)
        if (!hit) continue
        const { command: id, args } = hit.binding
        const given = args === undefined ? [] : [args]
        // クリップボードを使うコマンドは、ブラウザがそのキーで同じ種類のクリップボードのイベントを起こすなら、行わずに待たせる（その場で使えなければ、次の範囲の同じキーを探す）。
        // イベントを起こさないキーに替えてあれば、下で、イベントの外でその場で行う
        const use = clipboardUseOf(id)
        const raised = options.clipboardEventOf?.(key)
        if (use !== undefined && raised !== undefined && (raised === "paste") === (use === "paste")) {
          const state = getState()
          if (
            !called(defs(), state, stage, id as CommandId) ||
            !isEnabled(defs(), state, stage, id as CommandId, given[0])
          )
            continue
          wait({ stage, id: id as CommandId, args: given, use })
          return KEY_WAITS
        }
        const call = command as (stage: string, id: string, ...args: unknown[]) => boolean
        // その場で使えないコマンドなら、次の範囲の同じキーを探す
        if (call(stage, id, ...given)) return true
      }
      return false
    },
  }
}
