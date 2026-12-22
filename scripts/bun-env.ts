// 子に渡す環境変数。子の bun が、子を動かすフォルダの .tool-versions の版になるようにする
import { existsSync } from "node:fs"
import { delimiter, dirname, join } from "node:path"

// env の PATH から、動いている bun（bun はその実行ファイル）の版の置き場を除いた物。
// asdf は、起動した版の置き場（<asdf>/installs/bun/<版>/bin）を PATH の先頭に足すので、そのままだと子の bun はフォルダに依らず親と同じ版になる。
// 除くと、同じ asdf の shims がフォルダの .tool-versions を読む。asdf の bun でないときと、PATH に shims の bun が無いときは、env のまま
export function envPerFolder(env: NodeJS.ProcessEnv = process.env, bun = process.execPath): NodeJS.ProcessEnv {
  const own = dirname(bun)
  const asdf = /^(.*)[\\/]installs[\\/]bun[\\/][^\\/]+[\\/]bin$/.exec(own)?.[1]
  if (asdf === undefined) return env
  const shims = join(asdf, "shims")
  const path = (env.PATH ?? "").split(delimiter)
  if (!path.includes(shims) || !existsSync(join(shims, "bun"))) return env
  return { ...env, PATH: path.filter(p => p !== own).join(delimiter) }
}
