// タスクボード: はじめに見せるストーリーの地図から、プロジェクトボード（全部のチケットをレーンに並べる）に入る
import type { Locator } from "@playwright/test"

export const showProjectBoard = (board: Locator) => board.getByRole("button", { name: "プロジェクトボード" }).click()
