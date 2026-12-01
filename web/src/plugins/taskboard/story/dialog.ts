// ストーリーのダイアログの定義（渡す値は、プロジェクトの id と、最初に選ぶストーリーの id〈無ければ最初のストーリー〉）
import { kit } from "../kit"

export const STORY_DIALOG = kit.defineDialogWith<{ project: string; story?: string }>()({ id: "story-dialog" })
