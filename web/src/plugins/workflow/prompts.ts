// ワークフローの初めの文。時期と Git が決める部分も、編集画面と AI への通知で同じ文を使う。
import { promptsFor, type Scene, type Settings, selected, type Target } from "./settings"

const INITIAL = {
  receive:
    "Read the ticket and what it points to, the prompts of its lane and tags, and the project's own instruction files. Follow any instruction to wait. If other AIs work on this project, do not edit a file another AI is editing: when you work on ticket branches, use your own git worktree; otherwise agree with them first on who edits which files. Report problems outside the ticket without fixing them.",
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
  unset: "Before committing to the main branch, merging, pushing or reporting completion",
  direct: "Before committing to the main branch",
  merge: "Before merging into the main branch",
  pr: "Before pushing to GitHub",
  none: "Before reporting completion",
}
const APPROVAL =
  "use question-ask for approval and wait. Do not use close-request-open for this step. Its button completes the ticket immediately. In the sheet, include where to look, changes, checks and results, what is unverified and what is uncommitted. If changes are requested, make and verify them, then ask again."
const GIT_START =
  "Run git status before editing. Do not commit, stash, reset or discard existing changes. Ask before editing those files. If this is not a Git repository, tell the user and do not run git init."
const BRANCH =
  "Branch from the project's main branch for this ticket. Ask if unsure which branch is main. Verify and commit only your changes."

export function initial(s: Settings, scene: Scene): string {
  const review = s.review ?? "before"
  const git = s.git ?? "unset"
  if (scene === "review") {
    if (review === "after")
      return "After delivery, request review with close-request-open. Include where to look, changes, checks and results, what is unverified and what is uncommitted. If changes are requested, make and verify them, then ask again."
    const finish =
      review === "both"
        ? "After delivery, request a second review with close-request-open. Include the outcome and remaining risks. If changes are requested, make and verify them, then ask again."
        : "After delivery, ask with close-request-open whether the ticket may be closed."
    return `${BEFORE[git]}, ${APPROVAL} ${finish}`
  }
  if (scene === "deliver") {
    const wait = review === "before" || review === "both"
    switch (git) {
      case "unset":
        return "Follow existing project instructions. If Git instructions are missing, ask how to handle Git before editing files in a Git repository. Do not assume permission to commit, merge or push."
      case "none":
        return "Do not use Git. Work on the files the ticket is about. Report the changed files and how to check the result."
      case "direct":
        return `${GIT_START} Work on the project's main branch. If another branch is checked out, ask before switching. ${wait ? "After approval, commit" : "Commit"} only your changes, adding files by path. Do not push.`
      case "merge":
        return `${GIT_START} ${BRANCH} ${wait ? "After approval, merge" : "Merge"} locally into the main branch and check the result. If a conflict cannot be resolved safely, stop and ask. Do not push.`
      case "pr":
        return `${GIT_START} ${BRANCH} ${wait ? "After approval, push" : "Push"} to the project's GitHub repository and open a PR with gh. If gh is missing or not signed in, push and ask the user to open the PR in the browser. If the push is refused, say why and wait. Record the PR URL in the ticket. Leave merging to the user.`
    }
  }
  return INITIAL[scene]
}
export function promptText(s: Settings, scene: Scene, target?: Target) {
  return selected(promptsFor(s, scene), target)?.text ?? initial(s, scene)
}
