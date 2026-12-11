// 裏窓が描く物（画面の入口がインスタンスに渡したもの）を、見た目から読むフック
import { fail } from "../../../core/errors"
import type { DrawRequest } from "../../../store/options"
import { useInstance } from "../../../ui/store-context"

// 裏窓のほかで描けば E215
export function useDrawRequest(widget: string): DrawRequest {
  return useInstance().drawRequest ?? fail("E215", { widget })
}
