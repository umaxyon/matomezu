// ストーリーのプロンプトを書くダイアログの定義（渡す値は、書くストーリーの id）
import { kit } from "../kit"

export const STORY_PROMPT_DIALOG = kit.defineDialogWith<{ story: string }>()({
  id: "story-prompt",
  title: "Story prompt",
})
