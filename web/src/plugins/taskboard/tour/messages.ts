// 使い方のツアー「タスクボード」（index.ts）と、そのスポットが指すランドマークの文言
import { defineMessages } from "../../../plugin-api"

export const TOUR_MESSAGES = defineMessages({
  "Make the project of the task board tours": {
    en: "Make the project of the task board tours",
    ja: "タスクボードのツアーのプロジェクトを作る",
  },
  "Tour project": { en: "Tour project", ja: "ツアーのプロジェクト" },
  "Tour story: login": { en: "Build the login screen", ja: "ログイン画面を作る" },
  "Tour story: settings": { en: "Build the settings screen", ja: "設定画面を作る" },
  "Tour ticket: screen": { en: "Draw the screen", ja: "画面の図を描く" },
  "Tour ticket: fields": { en: "Lay out the input fields", ja: "入力欄を並べる" },
  "Tour ticket: errors": { en: "Write the error messages", ja: "エラーの文を決める" },
  "Tour ticket: settings": { en: "Lay out the settings", ja: "設定の項目を並べる" },
  "Tour ticket: save": { en: "Add the save button", ja: "保存のボタンを置く" },
  "Tour ticket body": { en: "Write here what you ask an AI to do.", ja: "AI に頼むことを、ここに書きます。" },
  "Projects screen": { en: "Projects screen", ja: "プロジェクトの画面" },
  "Board switch": { en: "Board switch", ja: "ボードの切り替え" },
  "Task board": { en: "Task board", ja: "タスクボード" },
  "Taskboard tour: projects": {
    en: "The work you ask AIs to do is kept as tickets, listed here by project.",
    ja: "AI に頼む作業はチケットにして、プロジェクトごとにここに並べます。",
  },
  "Taskboard tour: list": {
    en: "Choose the projects to show here. You create and import projects here too.",
    ja: "画面に出すプロジェクトを選びます。プロジェクトを作る・取り込むのもここです。",
  },
  "Taskboard tour: switch": {
    en: "Switch between the story map and the project board.",
    ja: "ストーリーの地図と、プロジェクトボードを替えます。",
  },
  "Taskboard tour: lanes": {
    en: "A column for each stage of the work. Ticket cards line up in it; press one to open the ticket.",
    ja: "作業の段階ごとの列です。チケットのカードが並び、押すとチケットが開きます。",
  },
  "Taskboard tour: story map": {
    en: "Groups of tickets (stories) are laid out on a map.",
    ja: "チケットのまとまり（ストーリー）を地図に並べます。",
  },
  "Taskboard tour: assignee": {
    en: "Choose an AI's workroom as the assignee of a ticket, and that AI takes it on.",
    ja: "チケットの担当に AI のワークルームを選ぶと、その AI が受け持ちます。",
  },
})
