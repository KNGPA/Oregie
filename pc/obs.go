package main

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// ---------- trouver l'accès à OBS tout seul ----------

type accesObs struct {
	port  int
	mdp   string
	actif bool
	json  string // fichier modifiable (OBS 30.2 et plus)
}

func dossierObs() string {
	if d := os.Getenv("OREGIE_OBS"); d != "" {
		return d
	}
	d, _ := os.UserConfigDir()
	return filepath.Join(d, "obs-studio")
}

// Lit les réglages du serveur WebSocket dans les fichiers d'OBS de cet utilisateur.
func lireAcces() (a accesObs, trouve bool) {
	f := filepath.Join(dossierObs(), "plugin_config", "obs-websocket", "config.json")
	if b, err := os.ReadFile(f); err == nil {
		var j struct {
			Actif bool   `json:"server_enabled"`
			Port  int    `json:"server_port"`
			Auth  bool   `json:"auth_required"`
			Mdp   string `json:"server_password"`
		}
		if json.Unmarshal(b, &j) == nil && j.Port > 0 {
			a = accesObs{port: j.Port, actif: j.Actif, json: f}
			if j.Auth {
				a.mdp = j.Mdp
			}
			return a, true
		}
	}
	for _, n := range []string{"user.ini", "global.ini"} { // versions plus anciennes
		b, err := os.ReadFile(filepath.Join(dossierObs(), n))
		if err != nil {
			continue
		}
		dans := false
		a = accesObs{port: 4455}
		for _, l := range strings.Split(strings.TrimPrefix(string(b), "\ufeff"), "\n") {
			l = strings.TrimSpace(l)
			if strings.HasPrefix(l, "[") {
				dans = l == "[OBSWebSocket]"
				trouve = trouve || dans
				continue
			}
			k, v, _ := strings.Cut(l, "=")
			if !dans {
				continue
			}
			switch k {
			case "ServerEnabled":
				a.actif = v == "true"
			case "ServerPort":
				if p, e := strconv.Atoi(v); e == nil {
					a.port = p
				}
			case "ServerPassword":
				a.mdp = v
			}
		}
		if trouve {
			return a, true
		}
	}
	return accesObs{}, false
}

// Active le serveur WebSocket d'OBS (avec mot de passe). OBS doit être fermé pour qu'il relise le fichier.
func activerAcces() error {
	if ouvert, _ := obsOuvert(); ouvert {
		return errors.New("Ferme d'abord OBS, puis clique de nouveau.")
	}
	a, ok := lireAcces()
	if !ok || a.json == "" {
		return errors.New("Réglage introuvable. Active-le dans OBS : Outils, Paramètres du serveur WebSocket.")
	}
	b, err := os.ReadFile(a.json)
	if err != nil {
		return err
	}
	m := map[string]any{}
	if err = json.Unmarshal(b, &m); err != nil {
		return err
	}
	m["server_enabled"] = true
	m["auth_required"] = true
	if s, _ := m["server_password"].(string); len(s) < 6 {
		m["server_password"] = nouveauCode()
	}
	b, _ = json.MarshalIndent(m, "", "    ")
	return os.WriteFile(a.json, b, 0o600)
}

// ---------- liaison avec OBS ----------

const (
	evCourants = 2047 | 1<<19 // événements courants + déplacements d'éléments
	evNiveaux  = 1 << 16
)

type lienObs struct {
	mu      sync.Mutex
	ws      *websocket.Conn
	pret    bool
	abonne  int
	etat    string // "connecte", "ferme", "desactive", "refuse", "inconnu"
	niveaux map[string]float64
	dernier time.Time
	bouge   map[string]json.RawMessage
}

var obs = &lienObs{etat: "ferme", niveaux: map[string]float64{}, bouge: map[string]json.RawMessage{}}
var reveilObs = make(chan struct{}, 1)

func reveiller(c chan struct{}) {
	select {
	case c <- struct{}{}:
	default:
	}
}

func (o *lienObs) Etat() (string, bool) { o.mu.Lock(); defer o.mu.Unlock(); return o.etat, o.pret }
func (o *lienObs) poser(e string, pret bool) {
	o.mu.Lock()
	change := o.pret != pret || o.etat != e
	o.etat, o.pret = e, pret
	o.mu.Unlock()
	if change {
		relais.tous(bonjour())
	}
}
func (o *lienObs) ecrire(v any) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.ws == nil {
		return errors.New("OBS fermé")
	}
	o.ws.SetWriteDeadline(time.Now().Add(5 * time.Second))
	return o.ws.WriteJSON(v)
}

func boucleObs() {
	for {
		c := lireCfg()
		a, trouve := lireAcces()
		essais := []accesObs{}
		if trouve && a.actif {
			essais = append(essais, a)
		}
		if c.Port > 0 {
			essais = append(essais, accesObs{port: c.Port, mdp: c.Mdp})
		}
		etat := "ferme"
		if trouve && !a.actif && len(essais) == 0 {
			etat = "desactive"
		}
		if !trouve && len(essais) == 0 {
			etat = "inconnu"
			essais = append(essais, accesObs{port: 4455})
		}
		for _, e := range essais {
			err := obs.connecter(e)
			if err == errRefuse {
				etat = "refuse"
				continue
			}
			if err == errFini {
				etat = "ferme"
				break
			}
		}
		if ouvert, chemin := obsOuvert(); ouvert {
			if chemin != "" && chemin != c.Obs {
				changer(func(c *Config) { c.Obs = chemin })
			}
			if etat == "ferme" {
				etat = "muet" // OBS est ouvert mais ne répond pas encore
			}
		} else if etat == "refuse" {
			etat = "ferme"
		}
		obs.poser(etat, false)
		select {
		case <-reveilObs:
		case <-time.After(2 * time.Second):
		}
	}
}

var errRefuse, errFini = errors.New("mot de passe refusé"), errors.New("fini")

func (o *lienObs) connecter(a accesObs) error {
	d := websocket.Dialer{HandshakeTimeout: 3 * time.Second}
	ws, _, err := d.Dial(fmt.Sprintf("ws://127.0.0.1:%d", a.port), nil)
	if err != nil {
		return err
	}
	o.mu.Lock()
	o.ws = ws
	o.mu.Unlock()
	pret := false
	defer func() {
		ws.Close()
		o.mu.Lock()
		o.ws = nil
		o.mu.Unlock()
	}()
	for {
		_, b, err := ws.ReadMessage()
		if err != nil {
			if websocket.IsCloseError(err, 4009) {
				return errRefuse
			}
			if pret {
				return errFini
			}
			return err
		}
		var m struct {
			Op int             `json:"op"`
			D  json.RawMessage `json:"d"`
		}
		if json.Unmarshal(b, &m) != nil {
			continue
		}
		switch m.Op {
		case 0:
			var h struct {
				Auth *struct{ Salt, Challenge string } `json:"authentication"`
			}
			json.Unmarshal(m.D, &h)
			ab := o.abonnement()
			id := map[string]any{"rpcVersion": 1, "eventSubscriptions": ab}
			if h.Auth != nil {
				id["authentication"] = sha64(sha64(a.mdp+h.Auth.Salt) + h.Auth.Challenge)
			}
			o.mu.Lock()
			o.abonne = ab
			o.mu.Unlock()
			o.ecrire(map[string]any{"op": 1, "d": id})
		case 2:
			if !pret {
				pret = true
				if _, chemin := obsOuvert(); chemin != "" && chemin != lireCfg().Obs {
					changer(func(c *Config) { c.Obs = chemin })
				}
				o.poser("connecte", true)
			}
			o.reabonner()
		case 5:
			o.evenement(m.D)
		case 7:
			var r struct {
				Type   string `json:"requestType"`
				Id     string `json:"requestId"`
				Statut struct {
					Ok   bool   `json:"result"`
					Code int    `json:"code"`
					Mot  string `json:"comment"`
				} `json:"requestStatus"`
				D json.RawMessage `json:"responseData"`
			}
			if json.Unmarshal(m.D, &r) != nil {
				continue
			}
			de, n, ok := strings.Cut(r.Id, "|")
			i, e := strconv.Atoi(n)
			if ok && e == nil {
				rep := map[string]any{"i": i, "ok": r.Statut.Ok, "c": r.Statut.Code, "m": r.Statut.Mot}
				if len(r.D) > 0 {
					rep["d"] = r.D
				}
				relais.livrer(de, rep, r.Type == "GetSourceScreenshot")
			}
		}
	}
}

func sha64(s string) string {
	h := sha256.Sum256([]byte(s))
	return base64.StdEncoding.EncodeToString(h[:])
}

func (o *lienObs) abonnement() int {
	if relais.veutNiveaux() {
		return evCourants | evNiveaux
	}
	return evCourants
}
func (o *lienObs) reabonner() {
	ab := o.abonnement()
	o.mu.Lock()
	faire := o.pret && o.abonne != ab
	if faire {
		o.abonne = ab
	}
	o.mu.Unlock()
	if faire {
		o.ecrire(map[string]any{"op": 3, "d": map[string]any{"eventSubscriptions": ab}})
	}
}

// Niveaux et déplacements arrivent jusqu'à 60 fois par seconde : on les regroupe avant Internet.
func (o *lienObs) evenement(brut json.RawMessage) {
	var e struct {
		Type string          `json:"eventType"`
		D    json.RawMessage `json:"eventData"`
	}
	if json.Unmarshal(brut, &e) != nil {
		return
	}
	switch e.Type {
	case "InputVolumeMeters":
		var d struct {
			Inputs []struct {
				Nom string      `json:"inputName"`
				Mul [][]float64 `json:"inputLevelsMul"`
			} `json:"inputs"`
		}
		json.Unmarshal(e.D, &d)
		for _, i := range d.Inputs {
			v := o.niveaux[i.Nom]
			for _, c := range i.Mul {
				if len(c) > 1 {
					v = math.Max(v, c[1])
				}
			}
			o.niveaux[i.Nom] = v
		}
		if time.Since(o.dernier) < 200*time.Millisecond {
			return
		}
		o.dernier = time.Now()
		l := map[string]int{}
		for n, v := range o.niveaux {
			l[n] = -100
			if v > 0.00001 {
				l[n] = int(math.Round(20 * math.Log10(v)))
			}
		}
		o.niveaux = map[string]float64{}
		relais.auxNiveaux(map[string]any{"t": "niv", "l": l})
	case "SceneItemTransformChanged":
		var d struct {
			S string `json:"sceneName"`
			I int    `json:"sceneItemId"`
		}
		json.Unmarshal(e.D, &d)
		o.mu.Lock()
		if len(o.bouge) == 0 {
			time.AfterFunc(150*time.Millisecond, func() {
				o.mu.Lock()
				b := o.bouge
				o.bouge = map[string]json.RawMessage{}
				o.mu.Unlock()
				for _, x := range b {
					relais.tous(map[string]any{"e": "SceneItemTransformChanged", "d": x})
				}
			})
		}
		o.bouge[fmt.Sprint(d.S, "/", d.I)] = e.D
		o.mu.Unlock()
	default:
		m := map[string]any{"e": e.Type}
		if len(e.D) > 0 {
			m["d"] = e.D
		}
		relais.tous(m)
	}
}
