// model-trial の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_MODEL_TRIAL = {
  "@matomezu/model-trial:Model trial": "모델 테스트",
  "@matomezu/model-trial:Try whether an AI's model can work with matomezu":
    "AI 모델이 matomezu에서 작업할 수 있는지 시험합니다",
  "@matomezu/model-trial:Model trial result": "모델 테스트 결과",
  "@matomezu/model-trial:Start a model trial": "모델 테스트 시작",
  "@matomezu/model-trial:Record the progress of a model trial": "모델 테스트 진행 상황 기록",
  "@matomezu/model-trial:Reply in a model trial": "모델 테스트에서 답장",
  "@matomezu/model-trial:End a model trial": "모델 테스트 종료",
  "@matomezu/model-trial:Trial venue": "시험장",
  "@matomezu/model-trial:Read": "읽기",
  "@matomezu/model-trial:Read the workdesk and the ticket": "작업 책상과 티켓 읽기",
  "@matomezu/model-trial:Note": "메모",
  "@matomezu/model-trial:Answer a note": "메모에 답하기",
  "@matomezu/model-trial:Reply": "답장",
  "@matomezu/model-trial:Reply to a question from matomezu": "matomezu의 물음에 답장하기",
  "@matomezu/model-trial:Ask": "질문",
  "@matomezu/model-trial:Ask you a question and wait for the answer": "질문하고 답을 기다리기",
  "@matomezu/model-trial:Record": "기록",
  "@matomezu/model-trial:Record on the ticket": "티켓에 기록하기",
  "@matomezu/model-trial:Check request": "확인 요청",
  "@matomezu/model-trial:Open a close request": "종료 요청 보내기",
  "@matomezu/model-trial:Task: revision": "과제: 수정",
  "@matomezu/model-trial:Fix the work after it is sent back": "돌려받은 작업을 고치기",
  "@matomezu/model-trial:Passed": "통과",
  "@matomezu/model-trial:Passed after a stumble": "막힌 뒤 통과",
  "@matomezu/model-trial:Not passed": "통과하지 못함",
  "@matomezu/model-trial:Not tried": "시도하지 않음",
  "@matomezu/model-trial:It got through the basic flow": "기본 흐름을 통과했습니다",
  "@matomezu/model-trial:It got through, but stumbled in places": "통과했지만 막힌 곳이 있습니다",
  "@matomezu/model-trial:This model is not advised": "이 모델은 권하지 않습니다",
  "@matomezu/model-trial:The trial was cut short, so there is no score": "도중에 끝나 점수가 없습니다",
  "@matomezu/model-trial:The AI got other work, so the trial ended without answering for you":
    "AI에 다른 작업이 들어와 대신 답하지 않고 시험을 끝냈습니다",
  "@matomezu/model-trial:The trial could not stop. Try again in a moment.":
    "시험을 중지하지 못했습니다. 잠시 후 다시 시도하세요.",
  "@matomezu/model-trial:The model or effort changed during the trial, so it cannot tell whose score it is":
    "시험 중에 모델이나 effort가 바뀌어 어느 쪽 점수인지 정할 수 없습니다",
  "@matomezu/model-trial:You stopped the trial": "사용자가 시험을 멈췄습니다",
  "@matomezu/model-trial:The window that ran the trial was closed or reloaded":
    "시험을 진행하던 창이 닫혔거나 새로 고쳐졌습니다",
  "@matomezu/model-trial:The AI left the workroom": "AI가 작업실을 떠났습니다",
  "@matomezu/model-trial:The AI stopped or did not answer (it may wait for a permission, have reached its usage limit, or need a restart)":
    "AI가 멈췄거나 답하지 않았습니다(허가를 기다리거나, 사용 한도에 도달했거나, 다시 시작해야 할 수 있습니다)",
  "@matomezu/model-trial:Model": "모델",
  "@matomezu/model-trial:Score": "점수",
  "@matomezu/model-trial:Tried on": "시험한 날",
  "@matomezu/model-trial:In a workroom now": "참가 중",
  "@matomezu/model-trial:{count} times": "{count}회",
  "@matomezu/model-trial:{got} / {points} points": "{got} / {points}점",
  "@matomezu/model-trial:It was nudged once": "한 번 재촉했습니다",
  "@matomezu/model-trial:Refused: {operation}": "거절된 조작: {operation}",
  "@matomezu/model-trial:One run. Git and talks between AIs are not tried.":
    "1회의 결과입니다. Git과 AI끼리의 대화는 시험하지 않았습니다.",
  "@matomezu/model-trial:Other runs": "다른 회차",
  "@matomezu/model-trial:The AI to try": "시험할 AI",
  "@matomezu/model-trial:Find out, before you start, whether matomezu works with this AI. It tries 6 operations of matomezu and one small task, and gives a score out of 100.":
    "이 AI로 matomezu를 쓸 수 있는지 시작하기 전에 확인합니다. matomezu 조작 6가지와 작은 과제 1가지를 시험해 100점 만점으로 보여 줍니다.",
  "@matomezu/model-trial:Results so far": "지금까지의 결과",
  "@matomezu/model-trial:Every model tried on this matomezu, with its latest scored run":
    "이 matomezu에서 시험한 모든 모델. 각각 점수가 있는 최신 1회",
  "@matomezu/model-trial:No model has been tried yet": "아직 시험한 모델이 없습니다",
  "@matomezu/model-trial:Press a row to see why it was refused, and its other runs":
    "행을 누르면 거절된 이유와 다른 회차를 볼 수 있습니다",
  "@matomezu/model-trial:No AI is in a workroom": "참가 중인 AI가 없습니다",
  "@matomezu/model-trial:Have an AI join a workroom, then come back here.":
    "AI를 작업실에 참가시킨 뒤 다시 열어 주세요.",
  "@matomezu/model-trial:Close": "닫기",
  "@matomezu/model-trial:The trial cannot start now": "지금은 시험을 시작할 수 없습니다",
  "@matomezu/model-trial:This AI has work in progress. Start the trial when it has none.":
    "이 AI는 작업 중입니다. 작업이 없을 때 시작해 주세요.",
  "@matomezu/model-trial:This AI still has work to hand over. Start the trial after that.":
    "이 AI에는 인계할 작업이 남아 있습니다. 인계가 끝난 뒤 시작해 주세요.",
  "@matomezu/model-trial:Add up the numbers (model trial)": "수를 합산하기(모델 시험)",
  "@matomezu/model-trial:The trial could not start": "시험을 시작하지 못했습니다",
  "@matomezu/model-trial:Start the trial?": "시험을 시작할까요?",
  "@matomezu/model-trial:It takes about 1 to 3 minutes, longer if the AI gets stuck, and uses the usage limit of this AI. The screen answers questions and gives the OK in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.":
    "1~3분 정도(AI가 막히면 더 오래) 걸리며 이 AI의 사용 한도를 씁니다. 질문에 대한 답과 OK는 화면이 대신합니다. 끝나면 이 AI의 대화를 비웁니다. 이 창은 열어 두세요.",
  "@matomezu/model-trial:Cancel": "취소",
  "@matomezu/model-trial:Start": "시작",
  "@matomezu/model-trial:On trial ({at} / {all}): {item}": "시험 중({at} / {all}): {item}",
  "@matomezu/model-trial:You can close this dialog and the trial goes on. Keep the window open.":
    "이 대화 상자를 닫아도 시험은 계속됩니다. 창은 열어 두세요.",
  "@matomezu/model-trial:Stop the trial": "시험 멈추기",
  "@matomezu/model-trial:Checked ✅ {score} points": "확인됨 ✅ {score}점",
  "@matomezu/model-trial:See if matomezu works with this AI": "이 AI로 matomezu를 쓸 수 있는지 시험하기",
  "@matomezu/model-trial:It gives a score out of 100": "100점 만점으로 나옵니다",
} as const satisfies Partial<Record<MessageKey, string>>
