// プラグインが配るファイルの URL。ビルトインプラグイン（@matomezu/<名前>）のファイルは、ビルドが画面の隣の files/<名前>/ に写す。
// 追加プラグインのファイルは配らない（NO_PLUGIN_FILE_URL）
import { NO_PLUGIN_FILE_URL } from "../core/assets"
import { matomezuError, problem } from "../core/errors"

const BUILTIN = /^@matomezu\/([a-z0-9-]+)$/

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

export function builtinFileUrl(plugin: string, path: string): string {
  const name = BUILTIN.exec(plugin)?.[1]
  if (!name || path.split("/").some(p => p === "" || p === "." || p === "..")) return NO_PLUGIN_FILE_URL
  return `files/${name}/${path.split("/").map(encodeURIComponent).join("/")}`
}
