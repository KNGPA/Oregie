package main

import (
	"embed"
	"encoding/json"
	"io/fs"
	"net"
	"net/http"
	"os"
	"strings"
	"time"
)

//go:embed page
var fichiers embed.FS

// Page de réglages, servie seulement à ce PC. Un site web ouvert dans le navigateur ne peut ni la lire
// (contrôle de l'hôte, pas de CORS) ni la commander (en-tête exigé).
func ouvrirPage() (func(), bool) {
	l, err := net.Listen("tcp", adresse)
	if err != nil {
		return nil, false
	}
	sous, _ := fs.Sub(fichiers, "page")
	mux := http.NewServeMux()
	mux.Handle("/", http.FileServer(http.FS(sous)))
	mux.HandleFunc("/api/etat", func(w http.ResponseWriter, _ *http.Request) {
		c := lireCfg()
		e, _ := obs.Etat()
		net, noms := relais.Etat()
		repondre(w, map[string]any{"version": version, "obs": e, "internet": net, "appareils": noms, "code": c.Code, "serveur": serveur,
			"nom": c.Nom, "eveil": c.Eveil, "auto": c.Auto, "peutOuvrir": cheminObs() != ""})
	})
	mux.HandleFunc("/api/faire", func(w http.ResponseWriter, q *http.Request) {
		if q.Method != http.MethodPost || q.Header.Get("X-Oregie") != "1" {
			http.Error(w, "refusé", http.StatusForbidden)
			return
		}
		var m struct {
			A, Nom, Mdp string
			Port        int
			On          bool
		}
		if json.NewDecoder(http.MaxBytesReader(w, q.Body, 4096)).Decode(&m) != nil {
			http.Error(w, "illisible", http.StatusBadRequest)
			return
		}
		var err error
		switch m.A {
		case "nom":
			if n := strings.TrimSpace(m.Nom); n != "" && len(n) <= 60 {
				changer(func(c *Config) { c.Nom = n })
				relais.tous(bonjour())
			}
		case "mdp":
			if m.Port <= 0 || m.Port > 65535 {
				m.Port = 4455
			}
			changer(func(c *Config) { c.Mdp, c.Port = m.Mdp, m.Port })
			reveiller(reveilObs)
		case "activer":
			if err = activerAcces(); err == nil {
				reveiller(reveilObs)
			}
		case "ouvrir":
			err = ouvrirObs()
		case "eveil":
			changer(func(c *Config) { c.Eveil = m.On })
		case "auto":
			changer(func(c *Config) { c.Auto = m.On })
			reglerDemarrage(m.On)
		case "reinitialiser":
			reinitialiser()
		case "quitter", "desinstaller":
			if m.A == "desinstaller" {
				reglerDemarrage(false)
				desinstaller()
			}
			go func() { time.Sleep(400 * time.Millisecond); os.Exit(0) }()
		}
		mot := ""
		if err != nil {
			mot = err.Error()
		}
		repondre(w, map[string]any{"ok": err == nil, "m": mot})
	})
	h := http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		if q.Host != adresse {
			http.Error(w, "refusé", http.StatusForbidden)
			return
		}
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		mux.ServeHTTP(w, q)
	})
	s := &http.Server{Handler: h, ReadHeaderTimeout: 5 * time.Second}
	return func() { s.Serve(l) }, true
}

func repondre(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	json.NewEncoder(w).Encode(v)
}
