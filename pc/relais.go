package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// Seules ces commandes sont acceptées à distance (la clé de stream, par exemple, n'est jamais lisible).
var permis = func() map[string]bool {
	m := map[string]bool{}
	for _, x := range strings.Fields(`GetVersion GetStats GetSceneCollectionList SetCurrentSceneCollection GetProfileList SetCurrentProfile
	GetVideoSettings GetSourceScreenshot GetSceneList CreateScene RemoveScene SetSceneName SetCurrentProgramScene SetCurrentPreviewScene
	GetInputList GetInputKindList CreateInput RemoveInput SetInputName GetInputSettings SetInputSettings GetInputPropertiesListPropertyItems
	GetInputMute SetInputMute GetInputVolume SetInputVolume GetSceneTransitionList SetCurrentSceneTransition SetCurrentSceneTransitionDuration
	TriggerStudioModeTransition GetSceneItemList CreateSceneItem RemoveSceneItem DuplicateSceneItem GetSceneItemTransform SetSceneItemTransform
	SetSceneItemEnabled SetSceneItemLocked SetSceneItemIndex GetVirtualCamStatus StartVirtualCam StopVirtualCam GetReplayBufferStatus
	StartReplayBuffer StopReplayBuffer SaveReplayBuffer GetStreamStatus StartStream StopStream GetRecordStatus StartRecord StopRecord
	PauseRecord ResumeRecord GetStudioModeEnabled SetStudioModeEnabled GetMediaInputStatus TriggerMediaInputAction`) {
		m[x] = true
	}
	return m
}()

type appareil struct {
	nom     string
	niveaux bool
	direct  *direct
}
type lienRelais struct {
	mu        sync.Mutex // état
	ecr       sync.Mutex // une écriture à la fois
	ws        *websocket.Conn
	appareils map[string]*appareil
}

var relais = &lienRelais{appareils: map[string]*appareil{}}
var reveilRelais = make(chan struct{}, 1)

func bonjour() map[string]any {
	e, pret := obs.Etat()
	return map[string]any{"t": "bonjour", "nom": lireCfg().Nom, "obs": pret, "etat": e, "peutOuvrir": cheminObs() != "", "direct": true}
}

func (r *lienRelais) brut(s string) {
	r.mu.Lock()
	ws := r.ws
	r.mu.Unlock()
	if ws == nil {
		return
	}
	r.ecr.Lock()
	defer r.ecr.Unlock()
	ws.SetWriteDeadline(time.Now().Add(10 * time.Second))
	if ws.WriteMessage(websocket.TextMessage, []byte(s)) != nil {
		ws.Close()
	}
}

// Par la liaison directe si elle existe, sinon par le relais.
func (r *lienRelais) envoyer(a string, v any) { r.livrer(a, v, false) }
func (r *lienRelais) livrer(a string, v any, image bool) {
	b, err := json.Marshal(v)
	if err != nil {
		return
	}
	r.mu.Lock()
	var d *direct
	if x := r.appareils[a]; x != nil {
		d = x.direct
	}
	r.mu.Unlock()
	if !d.envoyer(string(b), image) {
		r.brut(a + "|" + string(b))
	}
}
func (r *lienRelais) tous(v any) {
	r.mu.Lock()
	ids, directs := []string{}, 0
	for id, a := range r.appareils {
		ids = append(ids, id)
		if a.direct != nil {
			directs++
		}
	}
	r.mu.Unlock()
	if len(ids) == 0 {
		return
	}
	if directs == 0 {
		r.parRelais("*", v)
		return
	}
	for _, id := range ids {
		r.envoyer(id, v)
	}
}
func (r *lienRelais) veutNiveaux() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, a := range r.appareils {
		if a.niveaux {
			return true
		}
	}
	return false
}
func (r *lienRelais) auxNiveaux(v any) {
	r.mu.Lock()
	ids := []string{}
	for id, a := range r.appareils {
		if a.niveaux {
			ids = append(ids, id)
		}
	}
	r.mu.Unlock()
	for _, id := range ids {
		r.envoyer(id, v)
	}
}
func (r *lienRelais) Etat() (bool, []string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	noms := []string{}
	for _, a := range r.appareils {
		n := a.nom
		if n == "" {
			n = "Appareil"
		}
		noms = append(noms, n)
	}
	sort.Strings(noms)
	return r.ws != nil, noms
}

func boucleRelais() {
	pause := time.Second
	for {
		debut := time.Now()
		err := relais.connecter()
		if time.Since(debut) > 30*time.Second {
			pause = time.Second
		}
		if websocket.IsCloseError(errors.Unwrap(err), 4409) || websocket.IsCloseError(err, 4409) {
			pause = 20 * time.Second // le même lien est ouvert sur un autre PC : ne pas se le disputer
		}
		select {
		case <-reveilRelais:
			pause = time.Second
		case <-time.After(pause):
			if pause = pause * 3 / 2; pause > 8*time.Second {
				pause = 8 * time.Second
			}
		}
	}
}

func (r *lienRelais) connecter() error {
	code := lireCfg().Code
	d := websocket.Dialer{HandshakeTimeout: 10 * time.Second, Proxy: http.ProxyFromEnvironment, Subprotocols: []string{empreinte("regie-preuve:" + code)}}
	ws, _, err := d.Dial("ws"+strings.TrimPrefix(serveur, "http")+"/ws/"+empreinte("regie-salle:"+code)+"/host", nil)
	if err != nil {
		return err
	}
	r.mu.Lock()
	r.ws = ws
	r.mu.Unlock()
	stop := make(chan struct{})
	defer func() {
		close(stop)
		ws.Close()
		r.mu.Lock()
		r.ws = nil
		vieux := r.appareils
		r.appareils = map[string]*appareil{}
		r.mu.Unlock()
		for _, a := range vieux {
			if a.direct != nil {
				go a.direct.pc.Close()
			}
		}
		obs.reabonner()
	}()
	go func() {
		for {
			select {
			case <-stop:
				return
			case <-time.After(12 * time.Second):
				r.brut("ping")
			}
		}
	}()
	for {
		ws.SetReadDeadline(time.Now().Add(35 * time.Second))
		_, b, err := ws.ReadMessage()
		if err != nil {
			return err
		}
		s := string(b)
		if s == "pong" {
			continue
		}
		if strings.HasPrefix(s, "!") {
			r.salon(s[1:])
			continue
		}
		if de, corps, ok := strings.Cut(s, "|"); ok {
			r.recevoir(de, corps)
		}
	}
}

func (r *lienRelais) salon(s string) {
	var m struct {
		Clients []string `json:"clients"`
		Join    string   `json:"join"`
		Leave   string   `json:"leave"`
	}
	if json.Unmarshal([]byte(s), &m) != nil {
		return
	}
	if m.Leave != "" {
		r.fermerDirect(m.Leave, nil)
	}
	r.mu.Lock()
	if m.Clients != nil {
		r.appareils = map[string]*appareil{}
		for _, id := range m.Clients {
			r.appareils[id] = &appareil{}
		}
	}
	if m.Join != "" {
		r.appareils[m.Join] = &appareil{}
	}
	delete(r.appareils, m.Leave)
	r.mu.Unlock()
	if m.Join != "" {
		r.envoyer(m.Join, bonjour())
	} else if len(m.Clients) > 0 {
		r.tous(bonjour())
	}
	obs.reabonner()
}

func (r *lienRelais) recevoir(de, corps string) {
	var m struct {
		T   string         `json:"t"`
		N   float64        `json:"n"`
		Nom string         `json:"nom"`
		On  bool           `json:"on"`
		I   int            `json:"i"`
		Q   string         `json:"q"`
		D   map[string]any `json:"d"`
		S   string         `json:"s"`
	}
	if json.Unmarshal([]byte(corps), &m) != nil {
		return
	}
	r.mu.Lock()
	a := r.appareils[de]
	r.mu.Unlock()
	if a == nil {
		return
	}
	switch {
	case m.T == "ping":
		r.envoyer(de, map[string]any{"t": "pong", "n": m.N})
	case m.T == "salut":
		n := []rune(m.Nom)
		if len(n) > 30 {
			n = n[:30]
		}
		r.mu.Lock()
		a.nom = string(n)
		r.mu.Unlock()
	case m.T == "niv":
		r.mu.Lock()
		a.niveaux = m.On
		r.mu.Unlock()
		obs.reabonner()
	case m.T == "offre":
		go r.repondreOffre(de, m.S)
	case m.T == "ouvrir":
		go func() {
			mot := ""
			if err := ouvrirObs(); err != nil {
				mot = err.Error()
			}
			r.envoyer(de, map[string]any{"t": "ouvert", "ok": mot == "", "m": mot})
			reveiller(reveilObs)
		}()
	case m.Q != "":
		non := func(s string) { r.envoyer(de, map[string]any{"i": m.I, "ok": false, "m": s}) }
		if !permis[m.Q] {
			non("Commande non autorisée")
			return
		}
		if _, pret := obs.Etat(); !pret {
			non("OBS n'est pas connecté")
			return
		}
		if m.D == nil {
			m.D = map[string]any{}
		}
		if m.Q == "GetSourceScreenshot" {
			if w, ok := m.D["imageWidth"].(float64); !ok || w > 1280 {
				m.D["imageWidth"] = 480
			}
		}
		id := de + "|" + jsonInt(m.I)
		if obs.ecrire(map[string]any{"op": 6, "d": map[string]any{"requestType": m.Q, "requestId": id, "requestData": m.D}}) != nil {
			non("OBS n'est pas connecté")
		}
	}
}

func jsonInt(i int) string { b, _ := json.Marshal(i); return string(b) }

// Nouveau code : tous les appareils sont déliés.
func reinitialiser() {
	relais.tous(map[string]any{"t": "revoque"})
	time.Sleep(300 * time.Millisecond)
	changer(func(c *Config) { c.Code = nouveauCode() })
	relais.mu.Lock()
	if relais.ws != nil {
		relais.ws.Close()
	}
	relais.mu.Unlock()
	reveiller(reveilRelais)
}

var dernierLancement struct {
	sync.Mutex
	t time.Time
}

func ouvrirObs() error {
	if ouvert, _ := obsOuvert(); ouvert {
		return errors.New("OBS est déjà ouvert sur le PC, mais il ne répond pas encore.")
	}
	dernierLancement.Lock()
	defer dernierLancement.Unlock()
	if time.Since(dernierLancement.t) < 8*time.Second {
		return nil // déjà en train de s'ouvrir
	}
	c := cheminObs()
	if c == "" {
		return errors.New("OBS est introuvable sur ce PC.")
	}
	dernierLancement.t = time.Now()
	return lancer(c)
}
