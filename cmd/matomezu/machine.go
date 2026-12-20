package main

// 機の印: 同機ホスト（同じコンピューターで動く、ペアリングしたホスト）を見分ける短い値（Windows の MachineGuid を sha256 にした頭。worktree 重複通知で使う）

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
)

// machineMarkOf は、MachineGuid guid の機の印（guid が無ければ空）
func machineMarkOf(guid string) string {
	guid = strings.ToLower(strings.TrimSpace(guid))
	if guid == "" {
		return ""
	}
	sum := sha256.Sum256([]byte("matomezu-machine\x00" + guid))
	return hex.EncodeToString(sum[:8])
}

// machineGuidIn は、reg.exe query の出力 out の MachineGuid の値（無ければ空）
func machineGuidIn(out string) string {
	for _, line := range strings.Split(out, "\n") {
		f := strings.Fields(line)
		if len(f) == 3 && f[0] == "MachineGuid" && f[1] == "REG_SZ" {
			return f[2]
		}
	}
	return ""
}
