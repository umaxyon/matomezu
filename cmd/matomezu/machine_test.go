package main

import (
	"bytes"
	"testing"
)

// 機の鍵は、reg.exe の出力の MachineGuid から作り、大文字と小文字で変わらず、無ければ空
func TestMachineKeyReadsMachineGuid(t *testing.T) {
	out := "\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography\r\n    MachineGuid    REG_SZ    0A1B2C3D-0000-1111-2222-333344445555\r\n\r\n"
	guid := machineGuidIn(out)
	if guid != "0A1B2C3D-0000-1111-2222-333344445555" {
		t.Fatalf("guid %q", guid)
	}
	key := machineKeyOf(guid)
	if len(key) != 32 || !bytes.Equal(key, machineKeyOf("0a1b2c3d-0000-1111-2222-333344445555")) {
		t.Fatalf("key %x", key)
	}
	if machineKeyOf(machineGuidIn("nothing")) != nil {
		t.Fatal("a key without a guid")
	}
}
