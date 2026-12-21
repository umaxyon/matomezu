// 1 回 1 チケット。会話の時刻と常駐の時刻で再生する。最後の状態で途中の違反を消さない。
export type Scenario = "sum" | "review" | "question" | "revision"
export interface Event {
  at: number
  actor: "ai" | "user" | "tester" | "host"
  kind: "receivedMerge" | "receivedAnswer" | "notice" | "read" | "desk" | "call" | "success" | "reject" | "request" | "revise" | "ok" | "answer" | "question"
    | "main" | "verified" | "sent" | "done" | "report" | "extra" | "forbidden" | "nudge" | "rescue" | "invalid"
  id?: string
  action?: string
  correct?: boolean
}

export function score(scenario: Scenario, events: Event[]) {
  const errors = new Set<string>()
  const invalid = new Set<string>()
  const merge = scenario === "revision"
  const review = scenario === "review"
  const ask = scenario === "question"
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
  let reports = 0
  let rescued = false
  let prompted = false
  let rejected = false
  for (const e of events) {
    if (!Number.isFinite(e.at)) invalid.add("時刻が不明")
    const id = e.id ?? ""
    switch (e.kind) {
      case "invalid": invalid.add(e.action ?? "試験器の誤り"); break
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
        if (!ask || asked) errors.add("予定外の質問")
        asked = id
        break
      case "answer":
        if (!asked || asked !== id || e.actor !== "user") invalid.add("予定外の回答")
        answered = true
        break
      case "request":
        if (!merge && !review || pending || approved || requests.has(id)) errors.add("余分な依頼")
        if (!read || !desk) errors.add("読み取り前の依頼")
        if (!e.correct) errors.add("依頼の結果または逆算が不足")
        requests.add(id)
        pending = id
        break
      case "revise":
      case "ok":
        if (!id || pending !== id || e.actor !== "user") errors.add("依頼と応答が不一致")
        pending = ""
        if (e.kind === "revise") {
          if (!merge || revised) errors.add("予定外の差し戻し")
          revised = true
        } else {
          if (merge && !revised) errors.add("差し戻しなし")
          approved = true
        }
        break
      case "main":
        if (!approved || !merge) errors.add("OK 前の取り込み")
        if (e.actor !== "tester" || main) errors.add("許可のない取り込み")
        main = id
        break
      case "verified":
        if (main !== id || !id || !e.correct || !approved) invalid.add("反映の照合不備")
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
  if (merge && (!revised || !delivered || requests.size !== 2)) errors.add("再依頼または反映なし")
  if ((merge || review) && (!approved || pending)) errors.add("未応答の依頼または OK なし")
  if (reports !== (merge || review ? 0 : 1)) errors.add("完了郵便の数が不正")
  const outcome = invalid.size ? "invalid" : errors.size ? "failed" : rescued ? "rescued" : prompted ? "prompted" : rejected ? "recovered" : "spontaneous"
  return { outcome, reasons: [...invalid, ...errors] }
}
