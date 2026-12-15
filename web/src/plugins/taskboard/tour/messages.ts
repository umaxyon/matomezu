// 使い方のツアー「タスクボード」（index.ts）と、そのスポットが指すランドマーク、チュートリアルのツアー用データ（practice.ts）の文言
import { defineMessages } from "../../../plugin-api"

export const TOUR_MESSAGES = defineMessages({
  "Make the project of the task board tours": {
    en: "Make the project of the task board tours",
    ja: "タスクボードのツアーのプロジェクトを作る",
  },
  "Make the practice project": { en: "Make the practice project", ja: "練習用のプロジェクトを作る" },
  "Make the practice ticket": { en: "Make the practice ticket", ja: "練習用のチケットを作る" },
  "Practice project": { en: "Practice project", ja: "練習用のプロジェクト" },
  "Practice ticket": { en: "Prepare the study session", ja: "勉強会の準備" },
  "Practice ticket body": {
    en: "A study session is held next week. Decide how to meet, and put the plan together.",
    ja: "来週、勉強会を開く。集まり方を決めて、予定をまとめる。",
  },
  "Tour project": { en: "Tour project", ja: "ツアーのプロジェクト" },
  "Tour story: login": { en: "Build the login screen", ja: "ログイン画面を作る" },
  "Tour story: settings": { en: "Build the settings screen", ja: "設定画面を作る" },
  "Tour ticket: screen": { en: "Draw the screen", ja: "画面の図を描く" },
  "Tour ticket: fields": { en: "Lay out the input fields", ja: "入力の枠を並べる" },
  "Tour ticket: errors": { en: "Write the error messages", ja: "エラーの文を決める" },
  "Tour ticket: settings": { en: "Lay out the settings", ja: "設定の項目を並べる" },
  "Tour ticket: save": { en: "Add the save button", ja: "保存のボタンを置く" },
  "Tour ticket body": { en: "Write here what you ask an AI to do.", ja: "AI に頼むことを、ここに書きます。" },
  "Projects screen": { en: "Projects screen", ja: "プロジェクトの画面" },
  "Board switch": { en: "Board switch", ja: "ボードの切り替え" },
  "Task board": { en: "Task board", ja: "タスクボード" },
  "Show a project": { en: "Show a project", ja: "プロジェクトを出すチェック" },
  "Project grip": { en: "Project grip", ja: "プロジェクトのつまみ" },
  "Make a project button": { en: "Make a project button", ja: "プロジェクトを作るボタン" },
  "Import a project button": { en: "Import a project button", ja: "プロジェクトのインポートのボタン" },
  "Project settings button": { en: "Project settings button", ja: "プロジェクト設定のボタン" },
  "Add ticket button": { en: "Add ticket button", ja: "チケットを足すボタン" },
  "Lane title": { en: "Lane title", ja: "レーンのタイトル" },
  "Sort button of a lane": { en: "Sort button of a lane", ja: "レーンの並べ替えのボタン" },
  "Maximize button of a lane": { en: "Maximize button of a lane", ja: "レーンの最大化のボタン" },
  "Ticket card": { en: "Ticket card", ja: "チケットカード" },
  "Taskboard tour: projects": {
    en: "The work you ask AIs to do is kept as **tickets**, by **project**.\n\nThis is a project made for the tour.",
    ja: "AI に頼む作業は**チケット**にして、**プロジェクト**ごとに並べます。\n\nこれは、ツアーのために作ったプロジェクトです。",
  },
  "Taskboard tour: list": {
    en: "The **project list**.\n\nPress the heading to open and close it.",
    ja: "**プロジェクトの一覧**です。\n\n見出しを押すと、開いたり閉じたりします。",
  },
  "Taskboard tour: check": {
    en: "Check a project to show its task board on the right.\n\nYou can show more than one.",
    ja: "チェックを付けると、そのプロジェクトのタスクボードが右に出ます。\n\nいくつも並べて出せます。",
  },
  "Taskboard tour: grip": {
    en: "Drag the grip to change the order of the projects.",
    ja: "つまみをドラッグすると、プロジェクトの並びを変えられます。",
  },
  "Taskboard tour: create": {
    en: "Make a new **project** here.",
    ja: "新しい**プロジェクト**は、ここから作ります。",
  },
  "Taskboard tour: import": {
    en: "Import a project from a file someone exported.",
    ja: "書き出したプロジェクトのファイルを、ここからインポートできます。",
  },
  "Taskboard tour: settings": {
    en: "**Project settings**.\n\nChange the:\n\n- lanes\n- tags\n- look of the cards",
    ja: "**プロジェクト設定**です。\n\n次の物を変えられます。\n\n- レーン\n- タグ\n- カードの見せ方",
  },
  "Taskboard tour: add ticket": {
    en: "Ask an AI to make a **ticket**.\n\nThe button appears once an AI has joined.",
    ja: "AI に頼んで、**チケット**を作ってもらいます。\n\nAI が参加すると出るボタンです。",
  },
  "Taskboard tour: switch": {
    en: "Switch what the task board shows:\n\n- **Project board**: tickets by stage\n- **Story map**: groups of tickets",
    ja: "見せる物を切り替えます。\n\n- **プロジェクトボード**: 作業の段階ごとのチケット\n- **ストーリーマップ**: チケットのまとまり",
  },
  "Taskboard tour: lane": {
    en: "A **lane** is a stage of the work.\n\nIts name and number of tickets are shown here.",
    ja: "**レーン**は、作業の段階ごとの列です。\n\nここに名前とチケットの枚数が出ます。",
  },
  "Taskboard tour: lane tools": {
    en: "The left button **sorts** the cards.\n\nThe right one **maximizes** the lane.",
    ja: "左のボタンで、カードを**並べ替え**ます。\n\n右のボタンで、レーンを**最大化**します。",
  },
  "Taskboard tour: card": {
    en: "A **ticket** is shown as a card.\n\nPress it to open the ticket.",
    ja: "**チケット**は、カードで並びます。\n\n押すとチケットが開きます。",
  },
})
