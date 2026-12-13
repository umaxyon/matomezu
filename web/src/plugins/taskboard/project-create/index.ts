// プロジェクトを作る所（プロジェクトの一覧の帯の［＋］・プロジェクトが無いときの作るボタン・参加を受け入れたときのダイアログの所）と、
// ウェルカムステッパーが開くスロットの名前（taskboard の ui で、core/catalog.ts の SlotTable に書き足す）
import { kit } from "../kit"

export { PROJECT_CREATE_DIALOG } from "./dialog"

// ウェルカムステッパーで、最初のプロジェクトを作ったあとに続けるウェルカムステッパーの段を置くスロット。並びが段の順で、段の名前はウィジェットの title（無ければ番号だけ）。
// 作ったプロジェクトの id・受け入れた参加者の id と、次の段へ進む next を受け取る。段は、利用者が決めるボタンを押したら、済んだ事の 1 文を渡して next を呼ぶ
export const FIRST_PROJECT_STEPS = kit.name("first-project-steps")

export interface FirstProjectStepProps {
  project: string
  participant: string
  next: (done: string) => void
}
