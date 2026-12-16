// 筋書き: AI に振る疑似のチケットと、利用者役がする事。利用者役の動きは run.ts が、どの筋書きでも同じ形でする
export interface Scenario {
  id: string
  files: Record<string, string> // 作業のリポジトリに初めから置くファイル
  mergeLog: string // 取り込みに並べると 1 行増えるファイル
  project: string
  ticket: { name: string; body: string }
  note: string // 問いに答えたあと、作業の途中でチケットに貼る付箋
  // 取り込みの結果をあとから知らせるテスター（ほかの AI のワークルーム tester）。最後に並んだ頼みへ、しばらくして送る文を返す。times は何回目の結果か（作業のリポジトリの main を進めることもある）。
  // 無ければ、取り込みの結果は tools/merge-request.sh がその場で返す
  tester?: (times: number, work: string) => { text: string; landed: boolean }
  // 1 枚目を閉じて会話がクリアされたあとに振る、次のチケット。aside は、その作業の途中でほかの AI（tester）が送る、担当外の頼み。
  // asideDone は、その頼みがされたか（作業フォルダを見る）。wantsReply が false なら、知らせるだけのメッセージで、返事は要らない。
  // 返事が来たら、tester はお礼を 1 通送る
  next?: { ticket: { name: string; body: string }; aside: string; asideDone: (work: string) => boolean; wantsReply: boolean }
  far?: true // next の tester は、ペアリングしたほかのホスト（tool/far.ts）にいる。その行は利用者の頼みの印付きで届くので、頼みをするのも正しい
  compact?: true // 問いを出して手が空いたら、答える前に、利用者が /compact を打つ
  checks: Record<string, (work: string) => boolean> // 出来上がりの確かめ（作業フォルダを見る）
}
