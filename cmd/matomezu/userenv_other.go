//go:build !windows

package main

// fillUserEnv は、Windows のほかでは何もしない（環境変数を絞る AI のプログラムも、HOME は渡す）
func fillUserEnv() {}
