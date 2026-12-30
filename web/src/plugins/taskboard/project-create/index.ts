// プロジェクトを作る所（プロジェクトの一覧の帯の［＋］・プロジェクトが無いときの作るボタン・参加を受け入れたときのダイアログの所）と、
// プロジェクト作成ステッパーが開くスロットの名前（taskboard の ui で、core/catalog.ts の SlotTable に書き足す）
import { kit } from "../kit"

export { PROJECT_CREATE_DIALOG } from "./dialog"

// 作成のあとに続けるプロジェクト作成ステッパーの段を置くスロット: 参加を受け入れたときのダイアログの物と、プロジェクトを作るダイアログの物。
// 並びが段の順で、段の名前はウィジェットの title（無ければ番号だけ）。段は、利用者が決めるボタンを押したら、済んだ事の 1 文を渡して next を呼ぶ。
// 決めるまでは操作 holdDialog（部品 DialogStep の hold）でダイアログを閉じさせず、保存を断られたなど先へ進めない間は手放すか、決めずに next で進むボタンを出す
export const FIRST_PROJECT_STEPS = kit.name("first-project-steps")
export const NEW_PROJECT_STEPS = kit.name("new-project-steps")

// 作ったプロジェクトの id と、次の段へ進む next
export interface ProjectStepProps {
  project: string
  next: (done: string) => void
}

// 参加を受け入れたときのダイアログの段は、受け入れた参加者の id も受ける
export interface FirstProjectStepProps extends ProjectStepProps {
  participant: string
}
