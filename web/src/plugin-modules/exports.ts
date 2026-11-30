// 画面の表（ui.ts）の名前ごとに、出している名前の一覧。ホストのエンジン（React なし）が、engine.js を作るときにマクロとして呼んで一覧だけを埋め込む。
// ホストは追加プラグインを変換するとき、この一覧に無い名前の import を断る（動いている matomezu に無い名前を、描くときまで気づかずに使わないため）
import { UI_MODULES } from "./ui"

export function uiExports(): Record<string, string[]> {
  return Object.fromEntries(Object.entries(UI_MODULES).map(([name, m]) => [name, Object.keys(m).sort()]))
}
