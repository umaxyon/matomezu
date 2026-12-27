// ペアリングの頼みがうまくいかなかったときの 1 行（文言の鍵）: 終わり方 phase と、refused のわけ reason から決める
export function failureText(p: { phase: string; reason: string | symbol }) {
  switch (p.phase) {
    case "declined":
      return "{name} declined"
    case "timed-out":
      return "Time ran out before it was accepted"
    case "key-mismatch":
      return "The key of {name} changed on the way. Try again"
    case "refused":
      return p.reason === "self"
        ? "This is this host itself"
        : p.reason === "busy"
          ? "{name} is answering other requests. Wait a little and try again"
          : p.reason === "protocol"
            ? "The version of matomezu on {name} does not match"
            : "{name} did not take the request"
    default:
      return "Could not reach the host"
  }
}
