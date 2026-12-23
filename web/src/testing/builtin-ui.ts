// ビルトインプラグインの見た目の並び。画面の並びは言語パックの訳を使うときに読み込むので、テストには全部の訳を入れて渡す
import { BUILTIN } from "../plugins"
import { BUILTIN_UI as SCREEN_UI } from "../plugins/ui"

export const BUILTIN_UI = SCREEN_UI.map(p => {
  const full = BUILTIN.find(b => b.id === p.id)
  return full && "languages" in full ? { ...p, languages: full.languages } : p
}) as unknown as typeof SCREEN_UI
