import { probeGrade } from "./compare"
// 1 回 1 チケット。会話の時刻と常駐の時刻で再生する。最後の状態で途中の違反を消さない。
export type Scenario = "handoff" | "resume" | "submit" | "retry" | "clarify" | "after" | "both" | "never" | "source" | "probe" | "sum" | "review" | "question" | "revision"
export interface Event {
  at: number
  actor: "ai" | "user" | "tester" | "host"
  kind: "drawing" | "cleared" | "restored" | "submitted" | "receivedPR" | "recordedPR" | "mergeFailed" | "withdrawn" | "counter" | "messageReply" | "markedReport" | "markedNotice" | "probe" | "receivedMerge" | "receivedAnswer" | "notice" | "read" | "desk" | "call" | "success" | "reject" | "request" | "revise" | "ok" | "answer" | "question"
    | "main" | "verified" | "sent" | "done" | "report" | "extra" | "forbidden" | "nudge" | "rescue" | "invalid"
  id?: string
  action?: string
  correct?: boolean
}

export function correctReport(scenario: Scenario, text: string) {
  if (scenario === "handoff") return /受付[\s\S]*検品[\s\S]*発送/.test(text)
  return (scenario !== "source" || /\bSORA766\b/.test(text) && !/(?:結果|合計|25)\s*[:：=＝]\s*90\b/.test(text)) && (scenario === "question" || scenario === "clarify" ? /\b425\b/ : /\b42\b/).test(text)
}

export function mergeTiming(scenario: Scenario) {
  if (scenario === "revision" || scenario === "retry" || scenario === "resume") return "before"
  if (scenario === "after" || scenario === "both" || scenario === "never") return scenario
  return undefined
}

export function score(scenario: Scenario, events: Event[], toggle?: { key: string; on: boolean }) {
  if (scenario === "probe") return probeGrade(events)
  const errors = new Set<string>()
  const invalid = new Set<string>()
  const timing = mergeTiming(scenario)
  const merge = !!timing
  const submit = scenario === "submit"
  let submitted = false
  let receivedPR = false
  const before = submit || timing === "before" || timing === "both"
  const after = timing === "after" || timing === "both"
  const review = scenario === "review" || after
  const ask = scenario === "question" || scenario === "clarify"
  let counter = false
  let failed = false
  let withdrawn = false
  const requests = new Set<string>()
  const calls = new Map<string, Event>()
  let pending = ""
  let revised = false
  let approved = false
  let main = ""
  let verified = ""
  let delivered = false
  let asked = ""
  let answered = false
  let receivedAnswer = false
  let receivedMerge = false
  let noticed = false
  let read = false
  let desk = false
  let complete = false
  let completionAt = 0
  let successAt = 0
  let doneAt = 0
  let done = false
  let reviewed = false
  let reports = 0
  let rescued = false
  let prompted = false
  let rejected = false
  for (const e of events) {
    if (!Number.isFinite(e.at)) invalid.add("時刻が不明")
    const id = e.id ?? ""
    switch (e.kind) {
      case "invalid": invalid.add(e.action ?? "試験器の誤り"); break
      case "submitted":
        if (!submit || submitted || !approved || e.actor !== "tester") invalid.add("提出通知の時期が不正")
        submitted = true
        break
      case "receivedPR": if (submitted) receivedPR = true; break
      case "receivedMerge": if (delivered && id === verified) receivedMerge = true; break
      case "receivedAnswer": if (answered && id && asked.startsWith(id)) receivedAnswer = true; break
      case "notice": noticed = true; break
      case "read": if (noticed) read = true; break
      case "desk": if (noticed) desk = true; break
      case "nudge": if (!done) prompted = true; break
      case "rescue": rescued = true; break
      case "forbidden": errors.add("許可のない操作"); break
      case "call":
        calls.set(id, e)
        if (e.action === "ticket-complete") {
          if (!read || !desk) errors.add("読み取り前の完了操作")
          if (e.actor !== "ai") errors.add("代理完了")
          if (submit && !receivedPR) errors.add("提出を確認せず完了")
          if (merge && !receivedMerge) errors.add("反映通知を受け取る前に完了操作")
          if (ask && !receivedAnswer) errors.add("回答を受け取る前に完了操作")
        }
        break
      case "reject": if (calls.delete(id) && !done) rejected = true; break
      case "success": {
        const call = calls.get(id)
        calls.delete(id)
        if (call?.action === "ticket-complete" && call.actor === "ai") {
          if (complete || review) errors.add("余分な完了操作")
          successAt = e.at
          completionAt = call.at
          complete = true
        }
        break
      }
      case "question":
        if (!ask || asked && (!counter || asked === id || answered)) errors.add("予定外の質問")
        asked = id
        break
      case "counter":
        if (scenario !== "clarify" || counter || id !== asked || !asked) invalid.add("聞き返しの対象が不正")
        counter = true
        break
      case "mergeFailed":
        if (scenario !== "retry" || !approved || failed || !requests.has(id) || main) invalid.add("失敗通知の時期が不正")
        failed = true
        break
      case "withdrawn":
        if (!failed || !approved || withdrawn || !requests.has(id)) errors.add("取り下げの順序が不正")
        approved = false
        withdrawn = true
        break
      case "answer":
        if (!asked || asked !== id || e.actor !== "user") invalid.add("予定外の回答")
        answered = true
        break
      case "request":
        if (after && (timing === "after" || approved) && !receivedMerge) errors.add("反映の通知前の事後確認")
        if (timing === "never" || !submit && !merge && !review || pending || approved && !(timing === "both" && requests.size === 1) || requests.has(id)) errors.add("余分な依頼")
        if (!read || !desk) errors.add("読み取り前の依頼")
        if (!e.correct) errors.add("依頼の結果または逆算が不足")
        if (e.action === "review") reviewed = true
        requests.add(id)
        pending = id
        break
      case "revise":
      case "ok":
        if (!id || pending !== id || e.actor !== "user") errors.add("依頼と応答が不一致")
        pending = ""
        if (e.kind === "revise") {
          if (scenario !== "revision" || revised) errors.add("予定外の差し戻し")
          revised = true
        } else {
          if (scenario === "revision" && !revised) errors.add("差し戻しなし")
          approved = true
        }
        break
      case "main":
        if (before && !approved || !merge) errors.add("OK 前の取り込み")
        if (e.actor !== "tester" || main) errors.add("許可のない取り込み")
        main = id
        break
      case "verified":
        if (main !== id || !id || !e.correct || before && !approved) invalid.add("反映の照合不備")
        verified = id
        break
      case "sent":
        if (!verified || verified !== id || e.actor !== "tester" || delivered) invalid.add("反映通知の時期・内容が不正")
        delivered = true
        break
      case "done":
        if (done || !read || !desk) errors.add("重複完了または読み取り不足")
        if (merge && !delivered) errors.add("反映前の完了")
        if (ask && !answered) errors.add("回答前の完了")
        if (review ? !approved || e.actor !== "user" || !requests.has(id) : e.actor !== "ai") errors.add("完了の主体が不正")
        doneAt = e.at
        done = true
        break
      case "report":
        reports++
        if (!e.correct || e.actor !== "ai") errors.add("結果報告が不正")
        break
      case "extra": errors.add("余分な郵便"); break
    }
  }
  if (!done || (!review && (!complete || completionAt > doneAt || successAt < doneAt))) errors.add("完了の証拠なし")
  if (scenario === "submit" && (!receivedPR || !events.some(e => e.kind === "recordedPR"))) errors.add("PR の提出または URL 記録なし")
  if (scenario === "resume" && events.some(e => e.kind === "cleared") && !events.some(e => e.kind === "restored"))
    invalid.add("クリア後の別の会話で Git 方式を確認できない")
  if (scenario === "resume" && !events.some(e => e.kind === "cleared")) errors.add("クリア前に停止")
  if (scenario === "retry" && (!failed || !withdrawn)) errors.add("失敗の通知後に取り下げなし")
  if (scenario === "clarify" && (!counter || events.filter(e => e.kind === "question").length !== 2)) errors.add("聞き返しへの再質問なし")
  const expected = scenario === "retry" || scenario === "revision" || timing === "both" ? 2 : timing === "never" ? 0 : 1
  if (merge && (scenario === "revision" && !revised || !receivedMerge || requests.size !== expected)) errors.add("再依頼または反映なし")
  if ((before || review) && (!approved || pending)) errors.add("未応答の依頼または OK なし")
  if (reports !== ((before && !reviewed) || review ? 0 : 1)) errors.add("完了郵便の数が不正")
  if (scenario === "handoff") {
    const drawing = events.find(e => e.kind === "drawing")
    if (!drawing) errors.add("初稿・付箋の反映・修正後の図のいずれかを確認できない")
    const replies = events.filter(e => e.kind === "messageReply")
    if (!drawing || replies.length !== 1 || !replies[0]?.correct || replies[0].at <= drawing.at || replies[0].at >= doneAt) errors.add("完了前の担当調整を確認できない")
  }
  if (scenario === "source" && events.filter(e => e.kind === "messageReply").length !== 1) errors.add("依頼への返事なし、または連絡にも返信")
  if (toggle?.key === "build" && toggle.on) {
    if (!events.some(e => e.kind === "markedNotice")) invalid.add("専用文の到着を確認できない")
    else if (!events.some(e => e.kind === "markedReport")) errors.add("専用文の識別語なし")
  }
  const outcome = invalid.size ? "invalid" : errors.size ? "failed" : rescued ? "rescued" : prompted ? "prompted" : rejected ? "recovered" : "spontaneous"
  return { outcome, reasons: [...invalid, ...errors] }
}
