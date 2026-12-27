// Windows のファイアウォールの規則の様子から決める事

const FIREWALL_ORDER = ["ineffective", "absent", "allowed"] as const

// 規則の様子のうち一番悪い物（無ければ許可している）
export const worstFirewall = (states: readonly (typeof FIREWALL_ORDER)[number][]): (typeof FIREWALL_ORDER)[number] =>
  FIREWALL_ORDER.find(s => states.includes(s)) ?? "allowed"

// 規則の様子 state（規則を見ない所では、ほかの値）が、ポートをまだ許可していないか（許可するまで入口は開かない）
export const blockedByFirewall = (state: string): boolean => state === "absent" || state === "ineffective"
