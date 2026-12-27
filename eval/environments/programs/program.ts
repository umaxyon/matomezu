// 環境ごとに違う所: 起動の仕方と、有れば会話への文の送り方。ほかは run.ts が同じ順で流す
export interface Place {
  dir: string // この回の試しのフォルダ
  work: string // 会話のフォルダ（matomezu のリポジトリの外）
  bin: string // PATH の先頭に置く、試しの matomezu の包みのフォルダ
  home: string // 試しの常駐の保管庫フォルダ
  repo: string
}

// 使うモデル。偽のモデルなら url
export type Model = { fake: string } | { real: string }

export interface Launch {
  cmd: string[]
  env: Record<string, string>
  own: string[] // 試しのフォルダの中を指さないと起動しない環境変数
}

export interface EnvProgram {
  title: string
  plugin: string // プラグインの入れ方（結果に残す）
  humanFirst: string[] // 起動してから文を打つまでに、人がする事
  humanReopen: string // 閉じて開き直すときに、人がする事
  version(place: Place): string // 起動したあとに読む
  // 設定を試しのフォルダに書き、起動のコマンドを答える
  prepare(place: Place, model: Model): Promise<Launch>
  // 起動したか。試しの場所で動いていなければ投げる
  started(place: Place): Promise<boolean>
  // 会話 session に、窓を通さずに文を送る。退室とクリアのあとの断りを見るときだけ使う（無ければ人が窓に打つ）
  say?(place: Place, session: string, text: string): Promise<void>
  // 会話 session を、製品の要約の機能で要約する（無ければ人が窓で要約のコマンドを打つ）
  compact?(place: Place, session: string): Promise<void>
}
