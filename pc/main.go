// Orégie View pour PC : tourne en arrière-plan, relie OBS au relais Internet, sans panneau ouvert dans OBS.
package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	version = "1.0.0"
	adresse = "127.0.0.1:4466" // page de réglages, visible seulement depuis ce PC
	alpha   = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
)

// Relais utilisé ; remplaçable à la fabrication ou par la variable OREGIE_SERVEUR (tests).
var serveur = "https://oregie.koffipaulandre.workers.dev"

type Config struct {
	Code  string `json:"code"`
	Nom   string `json:"nom"`
	Mdp   string `json:"mdp,omitempty"`  // seulement si saisi à la main
	Port  int    `json:"port,omitempty"` // idem
	Obs   string `json:"obs,omitempty"`  // chemin d'obs64.exe
	Eveil bool   `json:"eveil"`
	Auto  bool   `json:"auto"`
}

var (
	cfgMu sync.Mutex
	cfg   Config
)

func dossier() string {
	if d := os.Getenv("OREGIE_DOSSIER"); d != "" {
		return d
	}
	d, err := os.UserConfigDir()
	if err != nil {
		d = "."
	}
	return filepath.Join(d, "OregieView")
}

func nouveauCode() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	for i := range b {
		b[i] = alpha[b[i]&31]
	}
	return string(b)
}

func charger() (premiere bool) {
	b, err := os.ReadFile(filepath.Join(dossier(), "config.json"))
	if err == nil {
		err = json.Unmarshal(b, &cfg)
	}
	if err != nil || len(cfg.Code) != 16 {
		nom, _ := os.Hostname()
		if nom == "" {
			nom = "Mon OBS"
		}
		cfg = Config{Code: nouveauCode(), Nom: nom, Auto: true}
		sauver()
		return true
	}
	return false
}

// À appeler avec cfgMu tenu (ou avant le démarrage). Écrit à côté puis remplace, pour ne jamais perdre le lien.
func sauver() {
	d := dossier()
	os.MkdirAll(d, 0o700)
	b, _ := json.MarshalIndent(cfg, "", "  ")
	tmp := filepath.Join(d, "config.tmp")
	if os.WriteFile(tmp, b, 0o600) == nil {
		os.Rename(tmp, filepath.Join(d, "config.json"))
	}
}

func lireCfg() Config { cfgMu.Lock(); defer cfgMu.Unlock(); return cfg }
func changer(f func(*Config)) {
	cfgMu.Lock()
	f(&cfg)
	sauver()
	cfgMu.Unlock()
}

func empreinte(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:])[:32]
}

func main() {
	if s := os.Getenv("OREGIE_SERVEUR"); s != "" {
		serveur = s
	}
	serveur = strings.TrimRight(serveur, "/")
	fond := len(os.Args) > 1 && os.Args[1] == "--fond" // lancé par Windows au démarrage
	if !fond && installer() {
		return // la copie installée a pris le relais
	}
	page, ok := ouvrirPage()
	if !ok { // déjà en marche : on montre juste la page
		if !fond {
			ouvrirNavigateur("http://" + adresse)
		}
		return
	}
	premiere := charger()
	reglerDemarrage(lireCfg().Auto)
	go page()
	go boucleObs()
	go boucleRelais()
	go boucleEveil()
	if premiere || !fond {
		time.Sleep(300 * time.Millisecond)
		ouvrirNavigateur("http://" + adresse)
	}
	select {}
}
