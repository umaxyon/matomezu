// workroom-note の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_WORKROOM_NOTE = {
  "@matomezu/workroom-note:Workroom notebooks": "작업실 노트북",
  "@matomezu/workroom-note:Notes each workroom keeps across sessions: what is going on, and how to work here":
    "작업실마다 세션을 넘어 유지하는 노트: 진행 상황과 작업 방식",
  "@matomezu/workroom-note:Workroom note page": "작업실 노트",
  "@matomezu/workroom-note:Workroom note": "작업실 노트",
  "@matomezu/workroom-note:Operations note": "운영 노트",
  "@matomezu/workroom-note:Administrator's note": "관리자 노트",
  "@matomezu/workroom-note:Workroom note line": "작업실 노트 또는 운영 노트의 줄",
  "@matomezu/workroom-note:Workroom note lines": "작업실 노트의 줄",
  "@matomezu/workroom-note:Workroom note writers": "작업실 노트 작성자",
  "@matomezu/workroom-note:Project administrator's note": "프로젝트 관리자 노트",
  "@matomezu/workroom-note:characters": "자",
  "@matomezu/workroom-note:The most characters an AI can write in its workroom note":
    "AI가 작업실 노트에 쓸 수 있는 최대 글자 수",
  "@matomezu/workroom-note:The most characters an AI can write in its operations note":
    "AI가 운영 노트에 쓸 수 있는 최대 글자 수",
  "@matomezu/workroom-note:The most characters the administrator's AI can write in the administrator's note":
    "관리자의 AI가 관리자 노트에 쓸 수 있는 최대 글자 수",
  "@matomezu/workroom-note:The most characters a project administrator's AI can write in its note":
    "프로젝트 관리자의 AI가 노트에 쓸 수 있는 최대 글자 수",
  "@matomezu/workroom-note:{count} / {limit} characters": "{count} / {limit}자",
  "@matomezu/workroom-note:Today": "오늘",
  "@matomezu/workroom-note:{days} days ago": "{days}일 전",
  "@matomezu/workroom-note:1 day ago": "1일 전",
  "@matomezu/workroom-note:No lines yet": "아직 줄이 없습니다",
  "@matomezu/workroom-note:Add a line": "줄 추가",
  "@matomezu/workroom-note:Edit line": "줄 편집",
  "@matomezu/workroom-note:Remove line": "줄 제거",
  "@matomezu/workroom-note:Text": "글",
  "@matomezu/workroom-note:Note": "노트",
  "@matomezu/workroom-note:Over the limit of the {note} ({limit} characters) by {over}":
    "{note}의 제한({limit}자)을 {over}자 초과했습니다",
  "@matomezu/workroom-note:Cancel": "취소",
  "@matomezu/workroom-note:Save": "저장",
  "@matomezu/workroom-note:Could not write the line": "줄을 쓰지 못했습니다",
  "@matomezu/workroom-note:add workroom note line": "작업실 노트 또는 운영 노트에 줄 추가",
  "@matomezu/workroom-note:update workroom note line": "작업실 노트 또는 운영 노트의 줄 갱신",
  "@matomezu/workroom-note:remove workroom note line": "작업실 노트 또는 운영 노트의 줄 제거",
} as const satisfies Partial<Record<MessageKey, string>>
