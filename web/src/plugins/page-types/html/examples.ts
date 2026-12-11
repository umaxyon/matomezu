// HTMLの作例: 状況報告と画面の案。どちらも見せるだけの物（利用者が部品ごとに印を付けたり直したりできるのは matomezu のページ）。
// グラフは HTML で描かない（図面のデータの形で描く）
import type { ExampleDef } from "../../base"
import { kit } from "./kit"

type Text = (key: string) => string
const textOf =
  (t: (key: never) => string): Text =>
  key =>
    t(kit.message(key as never) as never)

// 状況報告: 数字のカード、分野ごとの様子の表（様子は色の付いた札）
const REPORT_STYLE = `<style>
body { font-family: sans-serif; color: #222; margin: 40px; }
h1 { font-size: 22px; margin: 0 0 4px; }
.sub { color: #666; font-size: 13px; margin-bottom: 20px; }
.cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-bottom: 24px; }
.card { border: 1px solid #d5dbe5; border-radius: 8px; padding: 12px 14px; }
.card .label { font-size: 12px; color: #666; }
.card .num { font-size: 30px; font-weight: bold; margin: 4px 0; }
.bar { height: 8px; background: #e6eaf0; border-radius: 4px; overflow: hidden; }
.bar > span { display: block; height: 100%; background: #3b82f6; }
h2 { font-size: 16px; border-bottom: 2px solid #3b82f6; padding-bottom: 4px; margin: 20px 0 10px; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { border-bottom: 1px solid #e0e4ea; padding: 7px 8px; text-align: left; }
th { background: #f3f5f9; }
.tag { display: inline-block; padding: 1px 10px; border-radius: 10px; font-size: 12px; color: #fff; }
.ok { background: #16a34a; } .late { background: #d97706; } .stop { background: #dc2626; }
</style>`

export const STATUS_REPORT_EXAMPLE: ExampleDef = {
  id: kit.name("status-report"),
  title: kit.message("Status report"),
  whenToUse: kit.message("To report how work is going, for the user to read"),
  aiDescription:
    "A report for the user only to read (not to talk over): the main figures in cards (one with a progress bar), then a table of each area with its state as a colored tag. Draw no charts in HTML: a chart goes on a drawing page (its data shape). To talk the numbers over with the user, draw them on a drawing page instead, as the drawing example @matomezu/drawing:talk-with-numbers does.",
  content: t => {
    const m = textOf(t)
    const card = (label: string, num: string, foot: string) =>
      `  <div class="card"><div class="label">${label}</div><div class="num">${num}</div>${foot}</div>`
    const row = (cells: readonly string[]) => `  <tr>${cells.map(c => `<td>${c}</td>`).join("")}</tr>`
    const tag = (kind: string, text: string) => `<span class="tag ${kind}">${text}</span>`
    return {
      paper: "@matomezu/base:a4",
      orientation: "portrait",
      html: [
        REPORT_STYLE,
        `<h1>${m("Launching the new service: status report")}</h1>`,
        `<div class="sub">${m("First week of December")}</div>`,
        `<div class="cards">`,
        card(m("Progress"), "72%", `<div class="bar"><span style="width:72%"></span></div>`),
        card(m("Tasks left"), m("14 tasks"), `<div class="label">${m("5 fewer than last week")}</div>`),
        card(m("Until the release"), m("9 days"), `<div class="label">${m("Released on December 16")}</div>`),
        "</div>",
        `<h2>${m("Each area")}</h2>`,
        "<table>",
        `  <tr>${[m("Area"), m("In charge"), m("State"), m("Note")].map(c => `<th>${c}</th>`).join("")}</tr>`,
        row([m("Development"), m("Sato"), tag("ok", m("On track")), m("2 screens left")]),
        row([m("Sales"), m("Suzuki"), tag("late", m("Late")), m("Waiting for the price list to be checked")]),
        row([m("Support"), m("Tanaka"), tag("stop", m("Stopped")), m("No one is in charge of the manual yet")]),
        "</table>",
      ].join("\n"),
    }
  },
}

// 画面の案: 窓の中の入力の画面。入力の誤りを 1 つ見せる
const SCREEN_STYLE = `<style>
body { margin: 40px; font-family: sans-serif; color: #1f2937; }
.note { font-size: 13px; color: #6b7280; margin-bottom: 16px; }
.window { width: 420px; margin: 0 auto; border: 1px solid #d1d5db; border-radius: 10px; box-shadow: 0 6px 20px rgba(0,0,0,.12); overflow: hidden; }
.bar { background: #f3f4f6; padding: 8px 12px; font-size: 12px; color: #6b7280; border-bottom: 1px solid #e5e7eb; }
.bar span { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 4px; background: #f87171; }
.bar span + span { background: #fbbf24; } .bar span + span + span { background: #34d399; }
.body { padding: 24px 28px; }
h1 { font-size: 20px; margin: 0 0 18px; text-align: center; }
label { display: block; font-size: 13px; font-weight: bold; margin: 12px 0 4px; }
.input { border: 1px solid #d1d5db; border-radius: 6px; padding: 8px 10px; font-size: 14px; color: #9ca3af; }
.input.error { border-color: #dc2626; color: #1f2937; }
.err { color: #dc2626; font-size: 12px; margin-top: 4px; }
.check { margin: 16px 0; font-size: 13px; }
.check b { display: inline-block; width: 14px; height: 14px; border: 1px solid #9ca3af; border-radius: 3px; vertical-align: -2px; margin-right: 6px; }
.btn { background: #2563eb; color: #fff; text-align: center; padding: 10px; border-radius: 6px; font-weight: bold; }
.link { text-align: center; font-size: 13px; margin-top: 14px; color: #2563eb; }
</style>`

export const SCREEN_EXAMPLE: ExampleDef = {
  id: kit.name("screen"),
  title: kit.message("Screen design"),
  whenToUse: kit.message("To show exactly how a screen will look"),
  aiDescription:
    "A screen drawn as it will look (a window with a form, one input showing its error), to show its exact look. Only to show: the user cannot mark or change its parts as on matomezu's own pages, so to talk a design over, draw it on a drawing page.",
  content: t => {
    const m = textOf(t)
    return {
      paper: "@matomezu/base:a4",
      orientation: "portrait",
      html: [
        SCREEN_STYLE,
        `<div class="note">${m("The sign-up screen (showing an input error)")}</div>`,
        `<div class="window">`,
        `  <div class="bar"><span></span><span></span><span></span> ${m("Sign up")}</div>`,
        `  <div class="body">`,
        `    <h1>${m("Create an account")}</h1>`,
        `    <label>${m("Name")}</label><div class="input">${m("Hanako Yamada")}</div>`,
        `    <label>${m("Email address")}</label><div class="input error">hanako@example</div>`,
        `    <div class="err">${m("The email address is not in the right form")}</div>`,
        `    <label>${m("Password")}</label><div class="input">${m("8 characters or more")}</div>`,
        `    <div class="check"><b></b>${m("I agree to the terms of use")}</div>`,
        `    <div class="btn">${m("Register")}</div>`,
        `    <div class="link">${m("Already have an account? Log in")}</div>`,
        "  </div>",
        "</div>",
      ].join("\n"),
    }
  },
}
