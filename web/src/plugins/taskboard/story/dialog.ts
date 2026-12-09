// ストーリーのプロンプトを書くダイアログの定義（渡す値は、書くストーリーの id）

import { kit } from "../kit"
import { STORY } from "./story"

export const STORY_PROMPT_DIALOG = kit.defineDialogWith<{ story: string }>()({
  id: "story-prompt",
  title: "Story prompt",
  content: a => ({ kind: STORY.id, id: a.story }),
})
