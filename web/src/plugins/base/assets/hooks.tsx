// アセット（画像のバイト列。ホストがブックのデータとは別に、中身の sha256 を id にして持つ）を、ホストに置く・読む口のフック（base の ui が出す）
import { useMemo, useSyncExternalStore } from "react"
import { type AssetPut, NO_PLUGIN_FILE_URL } from "../../../core/assets"
import { matomezuError, problem } from "../../../core/errors"
import { useInstance } from "../../../ui/store-context"

// 画像のバイト列をホストのアセットの置き場に置く関数（アクションの外。答えの id をページが指す）。ホストが無いか、頼めなければ投げる
export function useImportAsset(): (bytes: Blob) => Promise<AssetPut> {
  return useInstance().putAsset
}

// アセット id の中身を読む URL を返す関数（ホストの無い窓では NO_ASSET_URL）
export function useAssetUrl(): (id: string) => string {
  return useInstance().assetUrl
}

// プラグインが配るファイルを読む URL を返す関数（プラグインの id と、そのプラグインのファイルの中の道から。配れなければ NO_PLUGIN_FILE_URL）
export function usePluginFileUrl(): (plugin: string, path: string) => string {
  return useInstance().pluginFileUrl
}

// プラグインが配る JSON のファイルの中身を読む関数（同じファイルは 1 度だけ読む。形は読む側が確かめる）。配れないか読めなければ投げる
export function useReadPluginFile(): (plugin: string, path: string) => Promise<unknown> {
  return useInstance().readPluginFile
}

// まだ読み終えていない（useLoadedPluginFile）
export const NOT_LOADED: unique symbol = Symbol("not loaded")
// このプラグインのファイルを、この窓は配れない（useLoadedPluginFile）
export const NO_PLUGIN_FILE: unique symbol = Symbol("no plugin file")

type Loading = { kind: "loading" } | { kind: "done"; value: unknown } | { kind: "failed"; error: unknown }
interface Load {
  now: Loading
  listeners: Set<() => void>
}
// 読んだ中身を parse した物の覚え（読み込みの Promise と parse ごと。host-client が同じファイルに同じ Promise を返すので、描くたびに読み直さない）
const loads = new WeakMap<Promise<unknown>, WeakMap<(json: unknown) => unknown, Load>>()

function loadOf(read: Promise<unknown>, parse: (json: unknown) => unknown, plugin: string, path: string): Load {
  const byParse = loads.get(read) ?? new WeakMap()
  loads.set(read, byParse)
  const known = byParse.get(parse)
  if (known) return known
  const load: Load = { now: { kind: "loading" }, listeners: new Set() }
  byParse.set(parse, load)
  const settle = (now: Loading) => {
    load.now = now
    for (const l of load.listeners) l()
  }
  read.then(
    json => {
      try {
        settle({ kind: "done", value: parse(json) })
      } catch {
        settle({
          kind: "failed",
          error: matomezuError(problem("E424", { plugin, path, status: "unexpected content" })),
        })
      }
    },
    error => settle({ kind: "failed", error }),
  )
  return load
}

const NO_LOAD: Load = { now: { kind: "loading" }, listeners: new Set() }

// プラグインが配る JSON のファイルを読み、parse で確かめる進み具合（読めないときに投げず、ほかの物を描く所が使う）。この窓が配れなければ NO_PLUGIN_FILE。
// parse はモジュールに置いた関数を渡す（同じ関数の結果を覚える）。失敗は覚えず、次に描き始めたとき読み直す
export function usePluginFileLoading(
  plugin: string,
  path: string,
  parse: (json: unknown) => unknown,
): Loading | typeof NO_PLUGIN_FILE {
  const instance = useInstance()
  const served = instance.pluginFileUrl(plugin, path) !== NO_PLUGIN_FILE_URL
  const load = useMemo(
    () => (served ? loadOf(instance.readPluginFile(plugin, path), parse, plugin, path) : NO_LOAD),
    [instance, served, plugin, path, parse],
  )
  const now = useSyncExternalStore(
    listener => {
      load.listeners.add(listener)
      return () => load.listeners.delete(listener)
    },
    () => load.now,
  )
  return served ? now : NO_PLUGIN_FILE
}

// プラグインが配る JSON のファイルを読み、parse で確かめた中身を返すフック（描く所から使う）。読み終えるまで NOT_LOADED、この窓が配れなければ NO_PLUGIN_FILE。
// 読めないか parse が投げたら、描くときに投げる（その所だけを止める）。parse はモジュールに置いた関数を渡す（同じ関数の結果を覚える）。失敗は覚えず、次に描き始めたとき読み直す
export function useLoadedPluginFile<T>(
  plugin: string,
  path: string,
  parse: (json: unknown) => T,
): T | typeof NOT_LOADED | typeof NO_PLUGIN_FILE {
  const now = usePluginFileLoading(plugin, path, parse)
  if (now === NO_PLUGIN_FILE) return NO_PLUGIN_FILE
  if (now.kind === "failed") throw now.error
  return now.kind === "done" ? (now.value as T) : NOT_LOADED
}

// アセットの種類（MIME の type）を聞く関数（ホストが無いか分からなければ undefined）
export function useAssetType(): (id: string) => Promise<string | undefined> {
  return useInstance().assetType
}

// 配布元の files/ にある静止画を検査して読む。読めないときは画像なし。
export function useReadPluginImage() {
  return useInstance().readPluginImage
}
