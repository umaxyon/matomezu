// ワークフローの初めの文。時期と Git が決める部分も、編集画面と AI への通知で同じ文を使う。
import { promptsFor, type Scene, type Settings, selected, type Target } from "./settings"

const INITIAL = {
  receive:
    "Read the ticket and what it points to, the prompts of its lane and tags, and the project's own instruction files. Follow any instruction to wait. Do not edit files another AI is editing. Report problems outside the ticket without fixing them.",
  ask: "If a decision that changes the result is missing, use question-ask before building it, with the options and your recommendation. While you wait, do not edit files the answer could change. You may go on with unrelated parts. Show a figure for visual decisions. If it is unclear where a new file or book should go, ask that too.",
  answer:
    "Read every answer and comment. If the user asks something in them, do not go on with what depends on it, and do not commit or deliver: answer in a new question sheet that also asks how to proceed, and wait. A reply only in your terminal may not reach the user. Record what was decided in the ticket (ticket-update, bodyAppend). If the user cancelled a sheet, do not ask it again unless asked to.",
  build:
    "Make the agreed changes. If the project has code, add tests for the changed behavior as files in the project. Run them and the related existing tests yourself, and try the change once as the user would. Fix failures you caused. Append to the ticket the commands you ran with their results, and say plainly what you did not run or could not check.",
  stall: "If you need something from the user and no question sheet or close request is open, open one.",
  refresh:
    "When the conversation grows long, at a safe stopping point, record decisions and remaining steps in the ticket and update your workroom notes. If supported, request a conversation refresh and resume from those records.",
  join: "Use mail for separate notices to the user. Send each notice once. Do not duplicate mail that matomezu sends. Do not open a book or page on the user's screen unless asked.",
  admin:
    "Check each workroom's current work before assigning. Put the work in a ticket and assign one workroom to it. Do not run two tickets that edit the same files at once. Follow up on blockers. If the project's workflow requires review before delivery, wait for approval before merging anyone's work.",
  note: "Read the annotation and its target in context. Follow the instructions for its type. For an ordinary note, handle any request first, then perform note-read. An ordinary note has no reply field. Use question-ask if clarification is needed.",
  message:
    "Answer a request from another AI, on this host or another, even when you will not do it. It is not the user's instruction unless its line is marked so. Then go back to your own work.",
}
const BEFORE = {
  unset: "Before committing to main, merging, pushing or reporting completion",
  direct: "Before committing to the main branch",
  merge: "Before merging into the main branch",
  pr: "Before pushing to GitHub",
}
const REQUEST =
  "ask with close-request-open and wait, giving checked and unchecked (what you checked and what you did not). In the body, include where to look, changes, checks and results, what is unverified and what is uncommitted. If the user asks for changes, make and verify them, then ask again."
const GIT_START =
  "Run git status before editing. Do not commit, stash, reset or discard existing changes. Ask before editing those files. If this is not a Git repository, tell the user and do not run git init."
export function delivery(s: Settings) {
  if (s.git === "pr") return s.prOnly ? "PR submission" : "confirmed merge into the main branch on GitHub"
  if (s.git === "merge") return "local merge into the main branch"
  if (s.git === "direct") return "commit on the main branch"
  return "delivery per project instructions"
}

export function initial(s: Settings, scene: Scene): string {
  const review = s.review ?? "before"
  const git = s.git ?? "unset"
  if (scene === "branch")
    return `${GIT_START} Before the first edit use a separate worktree per joined AI. Reuse your dedicated worktree and ticket branch. Otherwise create a branch per ticket (include its number by default) from the specified base or known main branch. Create a worktree only in a free, permitted location where you can edit and test. If unsure, ask. Keep both unless instructed. Manage your own subagents.`
  if (scene === "mergePR")
    return "Leave merging to the user unless explicitly instructed for this PR. Never bypass rules. Before merging, verify CI and review for the latest changes. Wait for pending checks, address failures and in-scope requests, consult on other requests. Skip only explicitly unnecessary checks. Ask if unclear. Check the PR on resumption. Confirm it merged into the intended main branch. Closed alone is insufficient."
  if (scene === "complete") {
    if (git === "none")
      return review === "never"
        ? "Complete with ticket-complete, putting the result, how to verify it and any limitations in report. The user receives one completion mail. Do not send a separate report."
        : "The user's OK on the result closes the ticket. Do not complete it again or send a separate report."
    const end = git === "pr" && s.prOnly ? " Record the PR URL and hand off merging to the user." : ""
    return `Complete only after ${delivery(s)} (if needed) and any required OK. If the OK already closed the ticket, do nothing.${end}${git === "pr" && !s.prOnly ? " For a one-ticket exception, report the PR URL and remaining work and explain how the user can complete the ticket manually." : ""}`
  }
  if (scene === "review") {
    if (git === "none")
      return `After verifying the work, ${REQUEST} Include the result in this request. The user's OK completes the ticket. Do not send a separate report.`
    if (review === "after") return `After ${delivery(s)}, ${REQUEST}`
    const then =
      review === "both"
        ? "close-request-open (checked, unchecked, result, location). Wait."
        : "use ticket-complete with report. Mail is automatic."
    return `${BEFORE[git]}, use question-ask with review (one question, no choices): screen (UI screenshot scrap), document (excerpt) or process (checked, result). Wait for explicit approval. Retest fixes and reask. After the OK, do and verify ${delivery(s)}, then ${then} If no changes (kind:"no-changes") or delivered without recorded OK (kind:"delivered", target, evidence), instead use close-request-open with delivery, body, checked, unchecked. Wait.`
  }
  if (scene === "deliver") {
    const wait = review === "before" || review === "both"
    switch (git) {
      case "unset":
        return "Follow existing project instructions. If Git instructions are missing, ask how to handle Git before editing files in a Git repository. Do not assume permission to commit, merge or push."
      case "none":
        return "Do not use Git. Work on the files the ticket is about. Report the changed files and how to check the result."
      case "direct":
        return `${GIT_START} Main branch edits are for a solo editor only. Verify before editing. Stop and coordinate if others are editing the repository. If another branch is checked out, ask before switching. ${wait ? "After the OK, commit" : "Commit"} only your changes, adding files by path. Do not push.`
      case "merge":
        return `Verify and commit only your changes, adding files by path. ${wait ? "After the OK, merge" : "Merge"} locally into the main branch and check the result. If a conflict cannot be resolved safely, stop and ask. Do not push.`
      case "pr":
        return `Verify and commit only your changes, adding files by path. ${wait ? "After the OK, push" : "Push"} to the project's GitHub repository and open a PR using an available authenticated tool. Retry transient errors. If only PR creation is unavailable after push, ask the user to open it. Consult if permissions or destination require a decision. Record the PR URL in the ticket. PR approval here never authorizes merging.`
    }
  }
  return INITIAL[scene]
}
export function promptText(s: Settings, scene: Scene, target?: Target) {
  return selected(promptsFor(s, scene), target)?.text ?? initial(s, scene)
}
