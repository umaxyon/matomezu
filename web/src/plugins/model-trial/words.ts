// 試験会場に出す言葉: 項目の短い名前（表の見出し）と長い名前、印、判定、点を付けずに終わった訳
import type { MessageKey } from "../../plugin-api"
import type { ProgressMark, TrialMark, TrialVerdict } from "./grade"
import type { TrialItem } from "./items"
import { kit } from "./kit"
import type { LaunchStop } from "./launch"
import { NOT_READY, type NotReady } from "./request"
import type { Interruption } from "./trial"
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

const MARK_WORDS: Readonly<Record<TrialMark, { sign: string; name: MessageKey }>> = {
  passed: { sign: "✓", name: kit.message("Passed") },
  stumbled: { sign: "△", name: kit.message("Passed after a stumble") },
  failed: { sign: "×", name: kit.message("Not passed") },
  unreached: { sign: "—", name: kit.message("Not tried") },
}

// 試験中の印（進み中は、字でなく回る輪を描く）
export const PROGRESS_MARK_WORDS: Readonly<Record<ProgressMark, { sign: string; name: MessageKey }>> = {
  ...MARK_WORDS,
  working: { sign: "", name: kit.message("In progress") },
  waiting: { sign: "・", name: kit.message("Not yet") },
}

export const VERDICT_WORDS: Readonly<Record<TrialVerdict, MessageKey>> = {
  passed: kit.message("It got through the basic flow"),
  stumbled: kit.message("It got through, but stumbled in places"),
  "not-advised": kit.message("This model is not advised"),
}

export const INTERRUPTION_WORDS: Readonly<Record<Interruption, MessageKey>> = {
  stopped: kit.message("The trial was stopped on the screen"),
  "window-closed": kit.message("The window that ran the trial was closed"),
  "participant-left": kit.message("The AI left the workroom"),
  "other-work": kit.message("The AI got other work, so the trial ended without answering for you"),
  "model-changed": kit.message("The model or effort changed during the trial, so it cannot tell whose score it is"),
  environment: kit.message(
    "The AI stopped or did not answer (it may wait for a permission, have reached its usage limit, or need a restart)",
  ),
}

// 頼みの試験を始められなかった訳: 相手のホストが返した物か、届かなかった結果の理由（似た物は 1 つにまとめる）
type NotStartedKind = NotReady | "no-window" | "refused" | "unreachable"
export const NOT_STARTED_WORDS: Readonly<Record<NotStartedKind, MessageKey>> = {
  "not-allowed": kit.message("That host does not allow trials from here. Allow them in its trial venue."),
  working: kit.message("This AI has work in progress. Start the trial when it has none."),
  "handing-over": kit.message("This AI still has work to hand over. Start the trial after that."),
  "on-trial": kit.message("This AI is on another trial"),
  "no-ai": kit.message("There is no AI in that workroom now"),
  expired: kit.message("It did not start within 5 minutes"),
  "not-prepared": kit.message("The trial could not be prepared on that host (its matomezu may be of another version)"),
  "no-window": kit.message("No screen is open on that host"),
  refused: kit.message("That host refused the trial. Check that it allows trials, and the version of its matomezu."),
  unreachable: kit.message("That host could not be reached, or did not answer"),
}

// 頼みの試験を始める前に、この窓が分かる始められない訳
export const STOP_WORDS: Readonly<Record<LaunchStop, MessageKey>> = {
  "project-gone": kit.message("The project is gone"),
  "nothing-to-try": kit.message("Every step to try is off. Add a condition, or turn a step on."),
  "not-paired": kit.message("{host} is not paired with this host"),
  "no-venue": kit.message("The matomezu of {host} has no trial venue"),
}

export function notStartedKind(why: string): NotStartedKind {
  if (why === "no-window" || why === "refused") return why
  if (why === "not-accepted") return "not-allowed"
  return NOT_READY.find(x => x === why) ?? "unreachable"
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
