// プラグインが配るファイルの URL。ビルトインプラグイン（@matomezu/<名前>）のファイルは、ビルドが画面の隣の files/<名前>/ に写す。
// 追加プラグインのファイルは、常駐がそのフォルダの files/ の中から配る（api/plugins/<id>/files/。id は道の 1 段に包む。無い・無効の物は常駐が 404）
import { NO_PLUGIN_FILE_URL } from "../core/assets"
import { matomezuError, problem } from "../core/errors"

declare const MATOMEZU_PANEL_FILES: Record<string, string>
const panelFiles = typeof MATOMEZU_PANEL_FILES === "undefined" ? undefined : MATOMEZU_PANEL_FILES

const BUILTIN = /^@matomezu\/([a-z0-9-]+)$/
// 追加プラグインの id（npm のパッケージ名の形。常駐の plugin.CheckID と同じ）
const ADDED = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/

// 追加プラグインの id の形か
export const isAddedPluginId = (id: string): boolean => ADDED.test(id)

// プラグインが配る JSON のファイルを読む関数（URL ごとに 1 度だけ読み、覚える。失敗は覚えない）
export function pluginFileReader(
  url: (plugin: string, path: string) => string,
  get: (url: string) => Promise<Response>,
): (plugin: string, path: string) => Promise<unknown> {
  const read = new Map<string, Promise<unknown>>()
  return (plugin, path) => {
    const at = url(plugin, path)
    if (at === NO_PLUGIN_FILE_URL) return Promise.reject(matomezuError(problem("E423", { plugin, path })))
    const known = read.get(at)
    if (known) return known
    const loading = get(at).then(async res => {
      if (!res.ok) throw matomezuError(problem("E424", { plugin, path, status: `${res.status}` }))
      return (await res.json()) as unknown
    })
    read.set(at, loading)
    loading.catch(() => read.delete(at))
    return loading
  }
}

export function pluginFileUrl(plugin: string, path: string): string {
  const parts = path.split("/")
  if (parts.some(p => p === "" || p === "." || p === "..")) return NO_PLUGIN_FILE_URL
  const at = parts.map(encodeURIComponent).join("/")
  const name = BUILTIN.exec(plugin)?.[1]
  if (name) {
    const file = `files/${name}/${at}`
    return panelFiles?.[file] ?? file
  }
  if (plugin.startsWith("@matomezu/") || !ADDED.test(plugin)) return NO_PLUGIN_FILE_URL
  return `api/plugins/${encodeURIComponent(plugin)}/files/${at}`
}
