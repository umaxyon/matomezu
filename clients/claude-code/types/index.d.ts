// matomezu の mod が会話の間だけ覚える値の型（plugin.json の types が指す。Claude Code は、mod の使う鍵がここにあるかを確かめる）

// 文を入力する所の上に出す行: 閉じている・開き方を選ぶ・横のタブを前に出した・AI がブラウザを使っている・開けなかった
export type MatomezuOpenRow =
  | { kind: "closed" }
  | { kind: "ask"; usualOpen: boolean }
  | { kind: "fronted"; tab: string }
  | { kind: "busy" }
  | { kind: "failed" }

// ボタンと知らせの字
export type MatomezuOpenWords = {
  open: string
  beside: string
  usual: string
  fronted: string
  reopen: string
  reopenLoses: string
  busy: string
  failed: string
}

declare module "claude-code" {
  interface PluginState {
    matomezu: { openShown: boolean; openRow: MatomezuOpenRow; openWords: MatomezuOpenWords }
  }
}
