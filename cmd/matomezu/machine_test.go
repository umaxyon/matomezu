package main

import "testing"

// 機の印は、reg.exe の出力の MachineGuid から作り、大文字と小文字で変わらず、無ければ空
func TestMachineMarkReadsMachineGuid(t *testing.T) {
	out := "\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography\r\n    MachineGuid    REG_SZ    0A1B2C3D-0000-1111-2222-333344445555\r\n\r\n"
	guid := machineGuidIn(out)
	if guid != "0A1B2C3D-0000-1111-2222-333344445555" {
		t.Fatalf("guid %q", guid)
	}
	mark := machineMarkOf(guid)
	if len(mark) != 16 || mark != machineMarkOf("0a1b2c3d-0000-1111-2222-333344445555") {
		t.Fatalf("mark %q", mark)
	}
	if machineMarkOf(machineGuidIn("nothing")) != "" {
		t.Fatal("a mark without a guid")
	}
}
