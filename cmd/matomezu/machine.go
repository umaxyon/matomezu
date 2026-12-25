package main

// 機の鍵: 同機ホスト（同じコンピューターで動く、ペアリングしたホスト）を見分ける証拠（peer.MachineProof）を作る鍵（Windows の MachineGuid から作る。worktree 重複通知で使う。ほかのホストへは送らない）

import (
	"crypto/sha256"
	"strings"
)

// machineKeyOf は、MachineGuid guid の機の鍵（guid が無ければ空）
func machineKeyOf(guid string) []byte {
	guid = strings.ToLower(strings.TrimSpace(guid))
	if guid == "" {
		return nil
	}
	sum := sha256.Sum256([]byte("matomezu-machine-key\x00" + guid))
	return sum[:]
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
