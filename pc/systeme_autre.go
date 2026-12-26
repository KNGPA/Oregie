//go:build !windows

package main

import (
	"os"
	"os/exec"
)

// Version d'essai pour Linux : sert aux tests avec un vrai OBS.
func installer() bool         { return false }
func desinstaller()           { os.RemoveAll(dossier()) }
func reglerDemarrage(bool)    {}
func ouvrirNavigateur(string) {}
func boucleEveil()            {}
func obsOuvert() (bool, string) {
	return exec.Command("pgrep", "-x", "obs").Run() == nil, ""
}
func cheminObs() string { p, _ := exec.LookPath("obs"); return p }
func lancer(c string) error {
	x := exec.Command(c, "--multi", "--minimize-to-tray")
	if err := x.Start(); err != nil {
		return err
	}
	go x.Wait()
	return nil
}
