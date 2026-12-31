// 起動する前の守り: 設定・会話・保管庫フォルダが、どれも試しのフォルダを指すかを見る。違えば起動しない
import { isAbsolute, relative } from "node:path"

export const inside = (dir: string, path: string): boolean => {
  const r = relative(dir, path)
  return isAbsolute(path) && r !== "" && !r.startsWith("..") && !isAbsolute(r)
}

// 偽のモデルの回は、この機械の外につながせない（つながらない口をプロキシにする）。設定を読み損ねた製品が本物のモデルを選んでも、文が外に出ない
// needs は、起動に要る物の配布元（製品が自分で取りに行く所）だけ
export const closed = (needs: string[] = []): Record<string, string> => Object.fromEntries(
  [
    ["HTTP_PROXY", "http://127.0.0.1:9"],
    ["HTTPS_PROXY", "http://127.0.0.1:9"],
    ["ALL_PROXY", "http://127.0.0.1:9"],
    ["NO_PROXY", ["127.0.0.1", "localhost", "::1", ...needs].join(",")],
  ].flatMap(([k, v]) => [
    [k, v],
    [(k as string).toLowerCase(), v],
  ]),
)

// env のうち、names の環境変数が試しのフォルダ dir の中を指さない物を、訳の文で返す
export function outside(dir: string, env: Record<string, string>, names: string[]): string[] {
  return names.flatMap(name => {
    const at = env[name]
    if (at === undefined) return [`${name} が無い（ふだんの場所を使う）`]
    return inside(dir, at) ? [] : [`${name} が試しのフォルダの外を指す: ${at}`]
  })
}
