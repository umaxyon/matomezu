// OS ごとの部品: 画面にキーとマウスを送り、画面の絵を読む。どこを押すか・いつまで待つか（screen.ts）は持たない
export type Key = "enter" | "escape" | "tab" | "down" | "end"

export interface Picture {
  w: number
  h: number
  gray: Uint8Array // 0〜255。左上から右へ
}

export interface Input {
  // アプリに渡す、画面につなぐ環境変数
  env: Record<string, string>
  type(text: string): Promise<void>
  key(name: Key): Promise<void>
  click(x: number, y: number): Promise<void> // 座標は size の大きさで
  size(): { w: number; h: number }
  picture(): Picture // 大きさは size と違うことがある（画素の倍率）
  // 題が title の窓を、決まった場所と大きさにそろえる（そろえられる OS だけ）。窓が出るまで待つ
  arrange?(title: string): Promise<void>
  close(): Promise<void> // アプリを終わらせる、人と同じ操作（窓の ×・Alt+F4・Cmd+Q）
  save(file: string): void // png
}
