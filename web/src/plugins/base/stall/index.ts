// 停滞と取り込みの促し（stall.ts）。郵便の種類を読むので、participant の入口と輪にならないよう、機能のフォルダを分ける
export { type BranchFacts, type StallFacts, workroomMergeNudgeFrom, workroomStallFrom } from "./stall"
