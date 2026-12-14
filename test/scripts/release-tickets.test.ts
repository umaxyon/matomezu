import { expect, test } from "bun:test"
import { integrateMessage, revertMessage } from "../../scripts/integration"
import { doneTicketsOf } from "../../scripts/release/tickets"

const merge = (sha: string, ticket: string, done: boolean) => ({
  sha,
  message: integrateMessage({ ticket, workroom: "sub1", branch: `feat/${ticket}`, ...(done ? { done } : {}) }, sha),
})

test("版に入ったチケットは、Done: true の取り込みのチケットだけ（途中の取り込みと none は数えない）", () => {
  const commits = [
    merge("a".repeat(40), "M-0001", false),
    { sha: "b".repeat(40), message: "M-0001: a commit of the branch" },
    merge("c".repeat(40), "M-0001", true),
    merge("d".repeat(40), "none", false),
    merge("e".repeat(40), "M-0002", true),
  ]
  expect(doneTicketsOf(commits)).toEqual(["M-0001", "M-0002"])
})

test("revert された取り込みは数えず、頼み直して入った物はその取り込みで数える", () => {
  const first = merge("a".repeat(40), "M-0003", true)
  const revert = {
    sha: "b".repeat(40),
    message: revertMessage(first.sha, { ticket: "M-0003", workroom: "sub1", branch: "feat/M-0003", done: true }),
  }
  expect(doneTicketsOf([first, revert])).toEqual([])
  expect(doneTicketsOf([first, revert, merge("c".repeat(40), "M-0003", true)])).toEqual(["M-0003"])
})
