// OS ごとの部品: 画面にキーとマウスを送り、画面の絵を読む。どこを押すか・いつまで待つか（screen.ts）は持たない
export type Key = "enter" | "escape"

// Linux と Windows の窓の大きさ。押す場所は、この大きさで決めてある（Mac の窓は、画面いっぱいに出る）
export const WIDTH = 1280
export const HEIGHT = 850

export interface Picture {
  w: number
  h: number
  gray: Uint8Array // 0〜255。左上から右へ
}

export interface Input {
  // アプリに渡す、画面につなぐ環境変数
  env: Record<string, string>
  type(text: string): Promise<void>
  key(name: Key, held?: boolean): Promise<void> // held は、Ctrl（Mac は Cmd）と Shift を押したまま
  click(x: number, y: number): Promise<void> // 座標は size の大きさで
  size(): { w: number; h: number }
  picture(): Picture // 大きさは size と違うことがある（画素の倍率）
  // 実行ファイルが exe のアプリの窓を前に出す。Windows では、題が title の窓を待って、決まった場所と大きさにそろえる
  arrange?(title: string, exe: string): Promise<void>
  // アプリを終わらせる、人と同じ操作（窓の ×・Alt+F4・Cmd+Q）。stays は、窓を閉じても裏に残る Windows のアプリで、メニューの終了（Ctrl+Q）を使う
  close(stays?: boolean): Promise<void>
  save(file: string): void // png
}
