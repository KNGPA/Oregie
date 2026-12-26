package main

import (
	"encoding/json"
	"sync"
	"time"

	"github.com/pion/webrtc/v3"
)

// Liaison directe appareil <-> PC (WebRTC), chiffrée. Le relais ne sert qu'à se trouver ;
// si le réseau l'empêche, tout continue par le relais.
var serveursStun = []webrtc.ICEServer{{URLs: []string{"stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"}}}

const morceau = 15000 // taille sûre pour tous les navigateurs

type direct struct {
	pc    *webrtc.PeerConnection
	acces sync.Mutex // protège cmd et img
	mu    sync.Mutex // un message long part en entier avant le suivant
	cmd   *webrtc.DataChannel
	muImg sync.Mutex
	img   *webrtc.DataChannel
}

func (d *direct) canaux() (cmd, img *webrtc.DataChannel) {
	d.acces.Lock()
	defer d.acces.Unlock()
	return d.cmd, d.img
}
func (d *direct) prete() bool { c, i := d.canaux(); return ouvert(c) && ouvert(i) }

func ouvert(c *webrtc.DataChannel) bool {
	return c != nil && c.ReadyState() == webrtc.DataChannelStateOpen
}

// "+" = la suite arrive, "=" = dernier morceau.
func pousser(mu *sync.Mutex, c *webrtc.DataChannel, s string) bool {
	mu.Lock()
	defer mu.Unlock()
	for len(s) > morceau {
		n := morceau
		for n > 0 && s[n]&0xC0 == 0x80 { // ne pas couper un caractère accentué
			n--
		}
		if c.SendText("+"+s[:n]) != nil {
			return false
		}
		s = s[n:]
	}
	return c.SendText("="+s) == nil
}

func (d *direct) envoyer(s string, image bool) bool {
	if d == nil {
		return false
	}
	cmd, img := d.canaux()
	if image {
		if !ouvert(img) {
			return false
		}
		if img.BufferedAmount() > 600000 { // réseau saturé : cette image-là est déjà trop vieille
			return true
		}
		return pousser(&d.muImg, img, s)
	}
	return ouvert(cmd) && pousser(&d.mu, cmd, s)
}

func (r *lienRelais) fermerDirect(id string, seulement *direct) {
	r.mu.Lock()
	a := r.appareils[id]
	var d *direct
	if a != nil && (seulement == nil || a.direct == seulement) {
		d, a.direct = a.direct, nil
	}
	r.mu.Unlock()
	if d != nil {
		go d.pc.Close()
	}
}

func (r *lienRelais) repondreOffre(de, sdp string) {
	pc, err := webrtc.NewPeerConnection(webrtc.Configuration{ICEServers: serveursStun})
	if err != nil {
		return
	}
	d := &direct{pc: pc}
	pc.OnDataChannel(func(c *webrtc.DataChannel) {
		switch c.Label() {
		case "cmd":
			d.acces.Lock()
			d.cmd = c
			d.acces.Unlock()
			c.OnMessage(func(m webrtc.DataChannelMessage) {
				if m.IsString {
					r.recevoir(de, string(m.Data))
				}
			})
		case "img":
			d.acces.Lock()
			d.img = c
			d.acces.Unlock()
		}
		c.OnOpen(func() {
			if !d.prete() {
				return
			}
			r.mu.Lock()
			a := r.appareils[de]
			var vieux *direct
			if a != nil {
				vieux, a.direct = a.direct, d
			}
			r.mu.Unlock()
			if a == nil {
				go pc.Close()
			}
			if vieux != nil && vieux != d {
				go vieux.pc.Close()
			}
		})
	})
	pc.OnConnectionStateChange(func(s webrtc.PeerConnectionState) {
		if s == webrtc.PeerConnectionStateFailed || s == webrtc.PeerConnectionStateClosed || s == webrtc.PeerConnectionStateDisconnected {
			r.fermerDirect(de, d)
			if s != webrtc.PeerConnectionStateClosed {
				go pc.Close()
			}
		}
	})
	if pc.SetRemoteDescription(webrtc.SessionDescription{Type: webrtc.SDPTypeOffer, SDP: sdp}) != nil {
		pc.Close()
		return
	}
	rep, err := pc.CreateAnswer(nil)
	if err != nil {
		pc.Close()
		return
	}
	fini := webrtc.GatheringCompletePromise(pc)
	if pc.SetLocalDescription(rep) != nil {
		pc.Close()
		return
	}
	select {
	case <-fini:
	case <-time.After(2500 * time.Millisecond):
	}
	r.parRelais(de, map[string]any{"t": "reponse", "s": pc.LocalDescription().SDP})
	time.AfterFunc(20*time.Second, func() { // jamais abouti : on libère
		if !d.prete() {
			pc.Close()
		}
	})
}

func (r *lienRelais) parRelais(a string, v any) {
	if b, err := json.Marshal(v); err == nil {
		r.brut(a + "|" + string(b))
	}
}
