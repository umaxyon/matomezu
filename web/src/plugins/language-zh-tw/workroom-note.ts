// workroom-note の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_WORKROOM_NOTE = {
  "@matomezu/workroom-note:Workroom notebooks": "工作室筆記本",
  "@matomezu/workroom-note:Notes each workroom keeps across sessions: what is going on, and how to work here":
    "各工作室跨工作階段保留的筆記：目前的狀況，以及在這裡的工作方式",
  "@matomezu/workroom-note:Workroom note page": "工作室筆記",
  "@matomezu/workroom-note:Workroom note": "工作室筆記",
  "@matomezu/workroom-note:Operations note": "維運筆記",
  "@matomezu/workroom-note:Administrator's note": "管理員筆記",
  "@matomezu/workroom-note:Workroom note line": "工作室筆記或維運筆記的一行",
  "@matomezu/workroom-note:Workroom note lines": "工作室筆記的各行",
  "@matomezu/workroom-note:Workroom note writers": "工作室筆記的撰寫者",
  "@matomezu/workroom-note:Project administrator's note": "專案管理員筆記",
  "@matomezu/workroom-note:characters": "字元",
  "@matomezu/workroom-note:The most characters an AI can write in its workroom note":
    "AI 在其工作室筆記中最多可寫的字元數",
  "@matomezu/workroom-note:The most characters an AI can write in its operations note":
    "AI 在其維運筆記中最多可寫的字元數",
  "@matomezu/workroom-note:The most characters the administrator's AI can write in the administrator's note":
    "管理員的 AI 在管理員筆記中最多可寫的字元數",
  "@matomezu/workroom-note:The most characters a project administrator's AI can write in its note":
    "專案管理員的 AI 在其筆記中最多可寫的字元數",
  "@matomezu/workroom-note:{count} / {limit} characters": "{count} / {limit} 字元",
  "@matomezu/workroom-note:Today": "今天",
  "@matomezu/workroom-note:{days} days ago": "{days} 天前",
  "@matomezu/workroom-note:1 day ago": "1 天前",
  "@matomezu/workroom-note:No lines yet": "尚無內容",
  "@matomezu/workroom-note:Add a line": "新增一行",
  "@matomezu/workroom-note:Edit line": "編輯連線",
  "@matomezu/workroom-note:Remove line": "移除行",
  "@matomezu/workroom-note:Text": "文字",
  "@matomezu/workroom-note:Note": "備註",
  "@matomezu/workroom-note:Over the limit of the {note} ({limit} characters) by {over}":
    "超過{note}的上限（{limit} 字元）{over}",
  "@matomezu/workroom-note:Cancel": "取消",
  "@matomezu/workroom-note:Save": "儲存",
  "@matomezu/workroom-note:Could not write the line": "無法寫入該行",
  "@matomezu/workroom-note:add workroom note line": "在工作室筆記或維運筆記新增一行",
  "@matomezu/workroom-note:update workroom note line": "更新工作室筆記或維運筆記的一行",
  "@matomezu/workroom-note:remove workroom note line": "移除工作室筆記或維運筆記的一行",
} as const satisfies Partial<Record<MessageKey, string>>
