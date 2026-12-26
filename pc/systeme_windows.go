package main

import (
	"bytes"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

var (
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	advapi32 = syscall.NewLazyDLL("advapi32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
)

func utf16(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }

const cleRun = `Software\Microsoft\Windows\CurrentVersion\Run`

func dossierInstall() string { return filepath.Join(os.Getenv("LOCALAPPDATA"), "OregieView") }
func exeInstalle() string    { return filepath.Join(dossierInstall(), "OregieView.exe") }
func raccourci() string {
	return filepath.Join(os.Getenv("APPDATA"), `Microsoft\Windows\Start Menu\Programs`, "Orégie View.url")
}

// Premier double-clic : se copie dans le dossier de l'utilisateur, puis lance cette copie. Aucun droit administrateur.
func installer() bool {
	moi, err := os.Executable()
	if err != nil || strings.EqualFold(moi, exeInstalle()) {
		return false
	}
	b, err := os.ReadFile(moi)
	if err != nil {
		return false
	}
	if deja, e := os.ReadFile(exeInstalle()); e == nil && bytes.Equal(deja, b) {
		return demarrerCopie()
	}
	// Mise à jour : demander à l'ancienne version de s'arrêter. Le lien (config.json) est conservé.
	q, _ := http.NewRequest("POST", "http://"+adresse+"/api/faire", bytes.NewReader([]byte(`{"a":"quitter"}`)))
	q.Header.Set("X-Oregie", "1")
	if r, e := (&http.Client{Timeout: 2 * time.Second}).Do(q); e == nil {
		r.Body.Close()
		time.Sleep(1200 * time.Millisecond)
	}
	os.MkdirAll(dossierInstall(), 0o755)
	if os.WriteFile(exeInstalle(), b, 0o755) != nil {
		return false // dossier refusé : on tourne depuis l'endroit actuel
	}
	os.MkdirAll(filepath.Dir(raccourci()), 0o755)
	os.WriteFile(raccourci(), []byte("[InternetShortcut]\r\nURL=http://"+adresse+"/\r\nIconFile="+exeInstalle()+"\r\nIconIndex=0\r\n"), 0o644)
	return demarrerCopie()
}
func demarrerCopie() bool { return exec.Command(exeInstalle()).Start() == nil }

func desinstaller() {
	os.Remove(raccourci())
	os.RemoveAll(dossier())
	// L'exécutable ne peut pas s'effacer pendant qu'il tourne : Windows s'en charge deux secondes après.
	c := exec.Command("cmd")
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CmdLine: `cmd /c ping -n 3 127.0.0.1 >nul & del /q "` + exeInstalle() + `"`}
	c.Start()
}

func reglerDemarrage(on bool) {
	if !on {
		advapi32.NewProc("RegDeleteKeyValueW").Call(uintptr(syscall.HKEY_CURRENT_USER), uintptr(unsafe.Pointer(utf16(cleRun))), uintptr(unsafe.Pointer(utf16("OregieView"))))
		return
	}
	moi, _ := os.Executable()
	v, _ := syscall.UTF16FromString(`"` + moi + `" --fond`)
	advapi32.NewProc("RegSetKeyValueW").Call(uintptr(syscall.HKEY_CURRENT_USER), uintptr(unsafe.Pointer(utf16(cleRun))), uintptr(unsafe.Pointer(utf16("OregieView"))),
		syscall.REG_SZ, uintptr(unsafe.Pointer(&v[0])), uintptr(len(v)*2))
}

func ouvrirNavigateur(u string) {
	shell32.NewProc("ShellExecuteW").Call(0, uintptr(unsafe.Pointer(utf16("open"))), uintptr(unsafe.Pointer(utf16(u))), 0, 0, 1)
}

// Dossier d'installation d'OBS, inscrit par son installateur (vue 64 bits puis 32 bits du registre).
func dossierInstallObs(vue uintptr) string {
	b := make([]uint16, 1024)
	n := uint32(len(b) * 2)
	const texte = 2 // RRF_RT_REG_SZ
	r, _, _ := advapi32.NewProc("RegGetValueW").Call(uintptr(syscall.HKEY_LOCAL_MACHINE), uintptr(unsafe.Pointer(utf16(`SOFTWARE\OBS Studio`))), 0, texte|vue, 0,
		uintptr(unsafe.Pointer(&b[0])), uintptr(unsafe.Pointer(&n)))
	if r != 0 {
		return ""
	}
	return syscall.UTF16ToString(b)
}

func obsOuvert() (bool, string) {
	s, err := syscall.CreateToolhelp32Snapshot(syscall.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return false, ""
	}
	defer syscall.CloseHandle(s)
	var e syscall.ProcessEntry32
	e.Size = uint32(unsafe.Sizeof(e))
	for err = syscall.Process32First(s, &e); err == nil; err = syscall.Process32Next(s, &e) {
		if !strings.EqualFold(syscall.UTF16ToString(e.ExeFile[:]), "obs64.exe") {
			continue
		}
		h, err := syscall.OpenProcess(0x1000, false, e.ProcessID)
		if err != nil {
			return true, ""
		}
		defer syscall.CloseHandle(h)
		b := make([]uint16, 1024)
		n := uint32(len(b))
		if r, _, _ := kernel32.NewProc("QueryFullProcessImageNameW").Call(uintptr(h), 0, uintptr(unsafe.Pointer(&b[0])), uintptr(unsafe.Pointer(&n))); r == 0 {
			return true, ""
		}
		return true, syscall.UTF16ToString(b[:n])
	}
	return false, ""
}

func cheminObs() string {
	l := []string{lireCfg().Obs}
	for _, vue := range []uintptr{0x00010000, 0x00020000} {
		if v := dossierInstallObs(vue); v != "" {
			l = append(l, filepath.Join(v, `bin\64bit\obs64.exe`))
		}
	}
	l = append(l, filepath.Join(os.Getenv("ProgramFiles"), `obs-studio\bin\64bit\obs64.exe`),
		filepath.Join(os.Getenv("ProgramFiles(x86)"), `Steam\steamapps\common\OBS Studio\bin\64bit\obs64.exe`))
	for _, c := range l {
		if i, err := os.Stat(c); c != "" && err == nil && !i.IsDir() {
			return c
		}
	}
	return ""
}

func lancer(chemin string) error {
	c := exec.Command(chemin, "--disable-shutdown-check") // sinon OBS peut attendre une réponse devant l'écran après une coupure
	c.Dir = filepath.Dir(chemin)                          // OBS l'exige pour trouver ses fichiers
	if err := c.Start(); err != nil {
		return err
	}
	return c.Process.Release()
}

// Option « garder le PC éveillé » : empêche la mise en veille automatique, l'écran peut s'éteindre.
func boucleEveil() {
	runtime.LockOSThread()
	f := kernel32.NewProc("SetThreadExecutionState")
	avant := false
	for {
		if on := lireCfg().Eveil; on != avant {
			v := uintptr(0x80000000) // ES_CONTINUOUS
			if on {
				v |= 1 // ES_SYSTEM_REQUIRED
			}
			f.Call(v)
			avant = on
		}
		time.Sleep(2 * time.Second)
	}
}
