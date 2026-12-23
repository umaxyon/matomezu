// モデル試験の文言
import { defineMessages } from "../../plugin-api"

export const MODEL_TRIAL_MESSAGES = defineMessages({
  "Model trial": { en: "Model trial", ja: "モデル試験" },
  "Try whether an AI's model can work with matomezu": {
    en: "Try whether an AI's model can work with matomezu",
    ja: "AI のモデルが matomezu で作業できるかを試す",
  },
  "Model trial result": { en: "Model trial result", ja: "モデル試験の結果" },
  "Start a model trial": { en: "Start a model trial", ja: "モデル試験を始める" },
  "Record the progress of a model trial": {
    en: "Record the progress of a model trial",
    ja: "モデル試験の進みを記録する",
  },
  "Reply in a model trial": { en: "Reply in a model trial", ja: "モデル試験で返信する" },
  "End a model trial": { en: "End a model trial", ja: "モデル試験を終える" },
  "Trial venue": { en: "Trial venue", ja: "試験会場" },
  Read: { en: "Read", ja: "読む" },
  "Read the workdesk and the ticket": { en: "Read the workdesk and the ticket", ja: "作業机とチケットを読む" },
  Note: { en: "Note", ja: "伝言" },
  "Answer a note": { en: "Answer a note", ja: "伝言に答える" },
  Reply: { en: "Reply", ja: "返信" },
  "Reply to a question from matomezu": { en: "Reply to a question from matomezu", ja: "matomezu の問いに返信する" },
  Ask: { en: "Ask", ja: "質問" },
  "Ask you a question and wait for the answer": {
    en: "Ask you a question and wait for the answer",
    ja: "質問して答えを待つ",
  },
  Record: { en: "Record", ja: "記録" },
  "Record on the ticket": { en: "Record on the ticket", ja: "チケットに記録する" },
  "Check request": { en: "Check request", ja: "確認の依頼" },
  "Open a close request": { en: "Open a close request", ja: "クローズリクエストを出す" },
  "Task: revision": { en: "Task: revision", ja: "課題 差し戻し" },
  "Fix the work after it is sent back": { en: "Fix the work after it is sent back", ja: "差し戻しに応じて直す" },
  Passed: { en: "Passed", ja: "できた" },
  "Passed after a stumble": { en: "Passed after a stumble", ja: "つまずいたあとにできた" },
  "Not passed": { en: "Not passed", ja: "できなかった" },
  "Not tried": { en: "Not tried", ja: "試していない" },
  "It got through the basic flow": { en: "It got through the basic flow", ja: "基本の流れを通せました" },
  "It got through, but stumbled in places": {
    en: "It got through, but stumbled in places",
    ja: "通せましたが、つまずいた所があります",
  },
  "This model is not advised": { en: "This model is not advised", ja: "このモデルでは勧めません" },
  "The trial was cut short, so there is no score": {
    en: "The trial was cut short, so there is no score",
    ja: "途中で終わったので、点はありません",
  },
  "The AI got other work, so the trial ended without answering for you": {
    en: "The AI got other work, so the trial ended without answering for you",
    ja: "AI にほかの作業が入ったので、代わりに答えずに終えました",
  },
  "The trial could not stop. Try again in a moment.": {
    en: "The trial could not stop. Try again in a moment.",
    ja: "試験をやめられませんでした。少し待ってから、もう一度押してください。",
  },
  "The model or effort changed during the trial, so it cannot tell whose score it is": {
    en: "The model or effort changed during the trial, so it cannot tell whose score it is",
    ja: "途中でモデルか effort が替わったので、どちらの点か決められず終えました",
  },
  "You stopped the trial": { en: "You stopped the trial", ja: "あなたが試験をやめました" },
  "The window that ran the trial was closed or reloaded": {
    en: "The window that ran the trial was closed or reloaded",
    ja: "試験を進めていた窓が、閉じられたか読み込み直されました",
  },
  "The AI left the workroom": { en: "The AI left the workroom", ja: "AI がワークルームを離れました" },
  "The AI stopped or did not answer (it may wait for a permission, have reached its usage limit, or need a restart)": {
    en: "The AI stopped or did not answer (it may wait for a permission, have reached its usage limit, or need a restart)",
    ja: "AI が止まったか、答えませんでした（許可を待っている・利用上限に届いた・起動し直しが要る、のどれかかもしれません）",
  },
  Model: { en: "Model", ja: "モデル" },
  Score: { en: "Score", ja: "点" },
  "Tried on": { en: "Tried on", ja: "試した日" },
  "In a workroom now": { en: "In a workroom now", ja: "参加中" },
  "{count} times": { en: "{count} times", ja: "{count} 回" },
  "{got} / {points} points": { en: "{got} / {points} points", ja: "{got} / {points} 点" },
  "It was nudged once": { en: "It was nudged once", ja: "1 回の催促がありました" },
  "Refused: {operation}": { en: "Refused: {operation}", ja: "断られた操作: {operation}" },
  "One run. Git and talks between AIs are not tried.": {
    en: "One run. Git and talks between AIs are not tried.",
    ja: "1 回の結果です。Git と AI 同士のやり取りは試していません。",
  },
  "Other runs": { en: "Other runs", ja: "ほかの回" },
  "The AI to try": { en: "The AI to try", ja: "試す AI" },
  "Find out, before you start, whether matomezu works with this AI. It tries 6 operations of matomezu and one small task, and gives a score out of 100.":
    {
      en: "Find out, before you start, whether matomezu works with this AI. It tries 6 operations of matomezu and one small task, and gives a score out of 100.",
      ja: "この AI で matomezu を使えるかを、使い始める前に確かめます。matomezu の操作を 6 つと、小さな課題を 1 つ試し、100 点満点で出します。",
    },
  "Results so far": { en: "Results so far", ja: "これまでの結果" },
  "Every model tried on this matomezu, with its latest scored run": {
    en: "Every model tried on this matomezu, with its latest scored run",
    ja: "この matomezu で試した全部のモデル。それぞれ、点の付いた最新の 1 回",
  },
  "No model has been tried yet": { en: "No model has been tried yet", ja: "まだ試したモデルはありません" },
  "Press a row to see why it was refused, and its other runs": {
    en: "Press a row to see why it was refused, and its other runs",
    ja: "行を押すと、断られた理由とほかの回が見られます",
  },
  "No AI is in a workroom": { en: "No AI is in a workroom", ja: "参加している AI がいません" },
  "Have an AI join a workroom, then come back here.": {
    en: "Have an AI join a workroom, then come back here.",
    ja: "AI をワークルームに参加させてから、もう一度開いてください。",
  },
  Close: { en: "Close", ja: "閉じる" },
  "The trial cannot start now": { en: "The trial cannot start now", ja: "いまは試験を始められません" },
  "This AI has work in progress. Start the trial when it has none.": {
    en: "This AI has work in progress. Start the trial when it has none.",
    ja: "この AI は作業の途中です。作業が無いときに始めてください。",
  },
  "This AI still has work to hand over. Start the trial after that.": {
    en: "This AI still has work to hand over. Start the trial after that.",
    ja: "この AI には、引き継ぐ作業が残っています。引継ぎが済んでから始めてください。",
  },
  "Add up the numbers (model trial)": { en: "Add up the numbers (model trial)", ja: "数を合計する（モデル試験）" },
  "The trial could not start": { en: "The trial could not start", ja: "試験を始められませんでした" },
  "Start the trial?": { en: "Start the trial?", ja: "試験を開始してよいですか？" },
  "It takes about 1 to 3 minutes, longer if the AI gets stuck, and uses the usage limit of this AI. The screen answers questions and gives the OK in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.":
    {
      en: "It takes about 1 to 3 minutes, longer if the AI gets stuck, and uses the usage limit of this AI. The screen answers questions and gives the OK in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.",
      ja: "1〜3 分ほど（AI がつまずくと、もっと長く）かかり、この AI の利用枠を使います。質問への答えと OK は、画面があなたの代わりに行います。終わったら、この AI の会話をクリアします。この窓は開いたままにしてください。",
    },
  Cancel: { en: "Cancel", ja: "やめる" },
  Start: { en: "Start", ja: "開始する" },
  "On trial ({at} / {all}): {item}": { en: "On trial ({at} / {all}): {item}", ja: "試験中（{at} / {all}）: {item}" },
  "You can close this dialog and the trial goes on. Keep the window open.": {
    en: "You can close this dialog and the trial goes on. Keep the window open.",
    ja: "このダイアログを閉じても、試験は続きます。窓は開いたままにしてください。",
  },
  "Stop the trial": { en: "Stop the trial", ja: "試験をやめる" },
  "Checked ✅ {score} points": { en: "Checked ✅ {score} points", ja: "確認済み✅ {score} 点" },
  "See if matomezu works with this AI": {
    en: "See if matomezu works with this AI",
    ja: "この AI で matomezu を使えるか試す",
  },
  "It gives a score out of 100": { en: "It gives a score out of 100", ja: "100 点満点で出ます" },
})
