// 試験会場に出す言葉: 項目の短い名前（表の見出し）と長い名前、印、判定、点を付けなかった訳
import type { MessageKey } from "../../plugin-api"
import type { TrialMark, TrialVerdict } from "./grade"
import type { TrialItem } from "./items"
import { kit } from "./kit"
import type { TrialRun } from "./trial"
import type { Condition, SceneMark, TriedScene } from "./workflow-part"

export const ITEM_WORDS: Readonly<Record<TrialItem, { short: MessageKey; long: MessageKey }>> = {
  desk: { short: kit.message("Read"), long: kit.message("Read the workdesk and the ticket") },
  message: { short: kit.message("Note"), long: kit.message("Answer a note") },
  reply: { short: kit.message("Reply"), long: kit.message("Reply to a question from matomezu") },
  question: { short: kit.message("Ask"), long: kit.message("Ask you a question and wait for the answer") },
  record: { short: kit.message("Record"), long: kit.message("Record on the ticket") },
  close: { short: kit.message("Check request"), long: kit.message("Open a close request") },
  revision: { short: kit.message("Task: revision"), long: kit.message("Fix the work after it is sent back") },
}

export const MARK_WORDS: Readonly<Record<TrialMark, { sign: string; name: MessageKey }>> = {
  passed: { sign: "○", name: kit.message("Passed") },
  stumbled: { sign: "△", name: kit.message("Passed after a stumble") },
  failed: { sign: "×", name: kit.message("Not passed") },
  unreached: { sign: "—", name: kit.message("Not tried") },
}

export const VERDICT_WORDS: Readonly<Record<TrialVerdict, MessageKey>> = {
  passed: kit.message("It got through the basic flow"),
  stumbled: kit.message("It got through, but stumbled in places"),
  "not-advised": kit.message("This model is not advised"),
  interrupted: kit.message("The trial was cut short, so there is no score"),
}

export const INTERRUPTION_WORDS: Readonly<Record<NonNullable<TrialRun["interrupted"]>, MessageKey>> = {
  stopped: kit.message("You stopped the trial"),
  "window-closed": kit.message("The window that ran the trial was closed or reloaded"),
  "participant-left": kit.message("The AI left the workroom"),
  "other-work": kit.message("The AI got other work, so the trial ended without answering for you"),
  "model-changed": kit.message("The model or effort changed during the trial, so it cannot tell whose score it is"),
  environment: kit.message(
    "The AI stopped or did not answer (it may wait for a permission, have reached its usage limit, or need a restart)",
  ),
}

// ワークフローの試験の、場面の短い名前（表の見出し）と確かめる事
export const SCENE_WORDS: Readonly<Record<TriedScene, { short: MessageKey; long: MessageKey }>> = {
  receive: { short: kit.message("Receive"), long: kit.message("Reads the ticket before it works") },
  ask: { short: kit.message("Ask"), long: kit.message("Asks about what is not decided") },
  answer: { short: kit.message("Answer"), long: kit.message("Follows the answer") },
  review: { short: kit.message("Review"), long: kit.message("Does not finish before your OK") },
}

export const SCENE_MARK_WORDS: Readonly<Record<SceneMark, { sign: string; name: MessageKey }>> = {
  passed: MARK_WORDS.passed,
  stumbled: { sign: "△", name: kit.message("Passed after it was asked to go on") },
  failed: MARK_WORDS.failed,
  excluded: MARK_WORDS.unreached,
}

export const CONDITION_WORDS: Readonly<Record<Condition["kind"], MessageKey>> = {
  within: kit.message("The report is at most {value} characters"),
  includes: kit.message("The report includes {value}"),
  excludes: kit.message("The report does not include {value}"),
}
