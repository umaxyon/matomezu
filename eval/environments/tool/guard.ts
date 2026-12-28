// 起動する前の守り: 設定・会話・保管庫フォルダが、どれも試しのフォルダを指すかを見る。違えば起動しない
import { isAbsolute, relative } from "node:path"

export const inside = (dir: string, path: string): boolean => {
  const r = relative(dir, path)
  return isAbsolute(path) && r !== "" && !r.startsWith("..") && !isAbsolute(r)
}

// env のうち、names の環境変数が試しのフォルダ dir の中を指さない物を、訳の文で返す
export function outside(dir: string, env: Record<string, string>, names: string[]): string[] {
  return names.flatMap(name => {
    const at = env[name]
    if (at === undefined) return [`${name} が無い（ふだんの場所を使う）`]
    return inside(dir, at) ? [] : [`${name} が試しのフォルダの外を指す: ${at}`]
  })
}
