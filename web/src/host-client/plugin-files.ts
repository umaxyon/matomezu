// プラグインが配るファイルの URL。ビルトインプラグイン（@matomezu/<名前>）のファイルは、ビルドが画面の隣の files/<名前>/ に写す。
// 追加プラグインのファイルは、常駐がまだ配らない
import { NO_PLUGIN_FILE_URL } from "../core/assets"

const BUILTIN = /^@matomezu\/([a-z0-9-]+)$/

export function builtinFileUrl(plugin: string, path: string): string {
  const name = BUILTIN.exec(plugin)?.[1]
  if (!name || path.split("/").some(p => p === "" || p === "." || p === "..")) return NO_PLUGIN_FILE_URL
  return `files/${name}/${path.split("/").map(encodeURIComponent).join("/")}`
}
