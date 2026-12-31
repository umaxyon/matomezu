import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { approvalProblem, RELEASE_ENVIRONMENT } from "../../scripts/release/environment"

const reviewers = { type: "required_reviewers", reviewers: [{ type: "User" }] }

test("承認者の付いた environment が無ければ、git のタグを付ける前に止める", () => {
  expect(approvalProblem({ environments: [] })).toContain("environment「release」が無い")
  expect(approvalProblem({ environments: [{ name: "other", protection_rules: [reviewers] }] })).toContain("が無い")
  expect(approvalProblem({ environments: [{ name: "release", protection_rules: [] }] })).toContain("承認者")
  expect(
    approvalProblem({ environments: [{ name: "release", protection_rules: [{ type: "branch_policy" }] }] }),
  ).toContain("承認者")
  expect(approvalProblem({ environments: [{ name: "release", protection_rules: [reviewers] }] })).toBeUndefined()
})

test("release.yml の npm に出す段は、確かめる environment の承認を待つ", () => {
  expect(readFileSync(".github/workflows/release.yml", "utf8")).toContain(`environment: ${RELEASE_ENVIRONMENT}\n`)
})
