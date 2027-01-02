// OS ごとの部品: 画面にキーとマウスを送り、画面の絵を読む。どこを押すか・いつまで待つかは持たない
export type Key = "enter" | "escape" | "tab" | "down" | "end" | "save" | "quit"

export interface Picture {
  w: number
  h: number
  gray: Uint8Array // 0〜255。左上から右へ
}

export interface Input {
  type(text: string): Promise<void>
  key(name: Key): Promise<void>
  click(x: number, y: number): Promise<void> // 座標は size の大きさで
  size(): { w: number; h: number }
  picture(): Picture // 大きさは size と違うことがある（画素の倍率）
  save(file: string): void // png
}
