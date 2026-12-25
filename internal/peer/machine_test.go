package peer

import "testing"

// 機の証拠は、同じ鍵で、答えた側と聞いた側がその順のときだけ通る。鍵の無いホストは証拠を出さず、受けもしない
func TestMachineProofHoldsForOnePair(t *testing.T) {
	t.Parallel()
	key := []byte("k1")
	proof := MachineProof(key, "b", "a")
	for _, c := range []struct {
		name            string
		key             []byte
		answerer, asker string
		proof           string
		want            bool
	}{
		{"the same pair", key, "b", "a", proof, true},
		{"passed on to another host", key, "b", "c", proof, false},
		{"answered by another host", key, "c", "a", proof, false},
		{"sent back to the host that made it", key, "a", "b", proof, false},
		{"another machine", []byte("k2"), "b", "a", proof, false},
		{"no proof", key, "b", "a", "", false},
		{"no key", nil, "b", "a", MachineProof(nil, "b", "a"), false},
	} {
		if got := MachineProven(c.key, c.answerer, c.asker, c.proof); got != c.want {
			t.Errorf("%s: %v", c.name, got)
		}
	}
	if got := MachineProof(nil, "b", "a"); got != "" {
		t.Errorf("a proof without a key: %s", got)
	}
}
