// 字 text を、正規表現の中でそのままの字として読む式にする（正規表現で意味を持つ記号の前に \ を足す）
export const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
