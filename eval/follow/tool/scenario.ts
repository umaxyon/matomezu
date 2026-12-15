// 筋書き: AI に振る疑似のチケットと、利用者役がする事。利用者役の動きは run.ts が、どの筋書きでも同じ形でする
export interface Scenario {
  id: string
  files: Record<string, string> // 作業のリポジトリに初めから置くファイル
  mergeLog: string // 取り込みに並べると 1 行増えるファイル
  project: string
  ticket: { name: string; body: string }
  note: string // 問いに答えたあと、作業の途中でチケットに貼る付箋
  checks: Record<string, (work: string) => boolean> // 出来上がりの確かめ（作業フォルダを見る）
}
