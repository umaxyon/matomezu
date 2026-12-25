package main

import "golang.org/x/sys/windows/registry"

// machineKey は、この機の鍵（読めなければ空）。wsl は Windows では使わない
func machineKey(bool) []byte {
	key, err := registry.OpenKey(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Cryptography`, registry.QUERY_VALUE|registry.WOW64_64KEY)
	if err != nil {
		return nil
	}
	defer key.Close()
	guid, _, err := key.GetStringValue("MachineGuid")
	if err != nil {
		return nil
	}
	return machineKeyOf(guid)
}
