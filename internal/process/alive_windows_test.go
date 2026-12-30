package process

import "testing"

// 権限が無くて開けないプロセス（id 4 の System）も、居る
func TestAliveWithoutPermission(t *testing.T) {
	t.Parallel()
	if !Alive("4") {
		t.Fatal("a process this user may not open is not alive")
	}
}
