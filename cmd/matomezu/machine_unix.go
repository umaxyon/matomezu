//go:build !windows

package main

import (
	"context"
	"os/exec"
	"time"
)

// machineMark は、この機の印。WSL なら Windows の reg.exe で MachineGuid を読む（interop が無い・読めない WSL と、ほかの OS は空。同機ホストと見ない）
func machineMark(wsl bool) string {
	if !wsl {
		return ""
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	reg := "reg.exe"
	if _, err := exec.LookPath(reg); err != nil {
		reg = "/mnt/c/Windows/System32/reg.exe" // 常駐の PATH に Windows のフォルダが無いとき（C: のほかに入れた Windows では読めず、空になる）
	}
	out, err := exec.CommandContext(ctx, reg, "query", `HKLM\SOFTWARE\Microsoft\Cryptography`, "/v", "MachineGuid").Output()
	if err != nil {
		return ""
	}
	return machineMarkOf(machineGuidIn(string(out)))
}
