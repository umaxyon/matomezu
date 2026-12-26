package peer

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
)

// MachineProof は、答える側のホスト answerer が機の鍵 key を知っている証拠。聞いた側のホスト asker にだけ通じる（ほかのホストに使い回せない）。
// 2 つの id は、TLS で確かめたホスト id（どちらも同じ長さ）を渡す。key か id が空なら空
func MachineProof(key []byte, answerer, asker string) string {
	if len(key) == 0 || answerer == "" || asker == "" {
		return ""
	}
	m := hmac.New(sha256.New, key)
	m.Write([]byte("matomezu-same-machine\x00" + answerer + "\x00" + asker))
	return hex.EncodeToString(m.Sum(nil))
}

// MachineProven は、ホスト answerer が asker に答えた証拠 proof が、機の鍵 key で作った物か（key が空なら、いつも違う）
func MachineProven(key []byte, answerer, asker, proof string) bool {
	want := MachineProof(key, answerer, asker)
	return want != "" && hmac.Equal([]byte(want), []byte(proof))
}
