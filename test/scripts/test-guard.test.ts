import { expect, test } from "bun:test"
import { hookOutput, judge } from "../../scripts/test-guard"

test("全部のテストを流すコマンドは断る", () => {
  for (const c of [
    "bun test",
    "cd web && bun test --bail",
    "bun run test",
    "bun run test:go",
    "bun run e2e",
    "go test ./...",
    "go test -count=1 ./...",
    "bunx playwright test",
    "bun x playwright test --workers=4",
    "FOO=1 timeout 600 bun test",
    "echo a; bun test 2>&1 | tail",
    "bun test --timeout 5000",
    "go test -count 1 ./...",
    "bunx playwright test --workers 4",
    "cat <<'EOF' > a.txt\nx\nEOF\nbun test",
  ])
    expect(judge(c), c).toBeDefined()
})

test("流す物を名指しした・絞ったテストは通す", () => {
  for (const c of [
    "bun test test/scripts/mem-cap.test.ts",
    "bun run test:go -run TestX",
    "MATOMEZU_TEST_LAN=1 bun run test:go -run TestLan",
    "bun run e2e e2e/favorites.spec.ts",
    "bunx playwright test e2e/x.spec.ts --workers=1",
    "bunx playwright test -g 書庫",
    "go test ./internal/server -run TestY",
    "bun run e2e:perf",
    "bun run e2e:webkit",
    "bun run typecheck",
    "bunx playwright test -c playwright.perf.config.ts",
    "bun test --timeout 5000 test/scripts/x.test.ts",
    // ヒアドキュメントと引用の中は見ない
    "python3 - <<'EOF'\nprint(1)\nbun test\nEOF",
    'git commit -m "a\nbun test\nb"',
    "grep -n 'bun test' notes.txt",
  ])
    expect(judge(c), c).toBeUndefined()
})

test("matomezu の枠を手で選ぶ systemd-run は断り、ほかの systemd-run と枠の名前を読むだけの物は通す", () => {
  expect(judge("systemd-run --user --scope --slice=matomezu-tests.slice -p MemoryMax=16G bun test")).toBeDefined()
  expect(judge("systemd-run --user --scope --slice matomezu-sessions.slice bunx tsc -p .")).toBeDefined()
  expect(judge("systemd-run --user --scope true")).toBeUndefined()
  expect(judge("journalctl -k | grep matomezu-tests.slice")).toBeUndefined()
})

test("断るときだけ deny を返し、読めない入力は通す", () => {
  const out = hookOutput(JSON.stringify({ tool_input: { command: "bun test" } }))
  expect(JSON.parse(out ?? "{}").hookSpecificOutput.permissionDecision).toBe("deny")
  expect(hookOutput(JSON.stringify({ tool_input: { command: "ls" } }))).toBeUndefined()
  expect(hookOutput("not json")).toBeUndefined()
})
