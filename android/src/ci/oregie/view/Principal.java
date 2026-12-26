package ci.oregie.view;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/** Orégie View pour Android : écrans servis par le relais, fonctions du téléphone gérées ici. */
public class Principal extends Activity {
    private static final int CAMERA = 1, FICHIER = 2;
    private String serveur;
    private WebView web;
    private PermissionRequest demandeCamera;
    private ValueCallback<Uri[]> choixFichier;

    @Override protected void onCreate(Bundle etat) {
        super.onCreate(etat);
        serveur = getString(R.string.serveur);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        creer();
        web.loadUrl(serveur + "/");
    }

    private void creer() {
        web = new WebView(this);
        web.setBackgroundColor(getResources().getColor(R.color.fond, null));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings r = web.getSettings();
        r.setJavaScriptEnabled(true);
        r.setDomStorageEnabled(true);          // mémorise les machines liées
        r.setMediaPlaybackRequiresUserGesture(false);
        r.setAllowFileAccess(false);
        r.setAllowContentAccess(false);
        r.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        r.setTextZoom(100);
        r.setUserAgentString(r.getUserAgentString() + " OregieView/1.0");
        web.setWebViewClient(new Navigation());
        web.setWebChromeClient(new Fonctions());
        setContentView(web, new ViewGroup.LayoutParams(-1, -1));
    }

    /** Vrai seulement pour notre propre site. */
    private boolean chezNous(Uri u) {
        Uri s = Uri.parse(serveur);
        return "https".equals(u.getScheme()) && s.getHost().equals(u.getHost()) && u.getPort() == s.getPort();
    }

    private class Navigation extends WebViewClient {
        // Méthode ancienne : appelée aussi par les Android récents via la nouvelle.
        @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
            Uri u = Uri.parse(url);
            if (chezNous(u)) return false;
            if ("oregie".equals(u.getScheme())) { v.loadUrl(serveur + "/"); return true; }
            if ("https".equals(u.getScheme())) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignore) { }
            }
            return true;
        }

        @Override public void onReceivedError(WebView v, WebResourceRequest q, WebResourceError e) {
            if (!q.isForMainFrame()) return;
            v.loadUrl("file:///android_asset/hors-ligne.html");
        }

        // Le moteur d'affichage a été fermé par Android (mémoire) : on repart au lieu de planter.
        // Android 8 et plus : pas de @Override, la méthode n'existe pas dans le SDK de compilation.
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            ((ViewGroup) v.getParent()).removeView(v);
            v.destroy();
            creer();
            web.loadUrl(serveur + "/");
            return true;
        }
    }

    private class Fonctions extends WebChromeClient {
        @Override public void onPermissionRequest(final PermissionRequest q) {
            boolean camera = false;
            for (String x : q.getResources()) camera |= PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x);
            if (!camera || !chezNous(q.getOrigin())) { q.deny(); return; }
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) accorder(q);
            else { demandeCamera = q; requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA); }
        }

        @Override public void onPermissionRequestCanceled(PermissionRequest q) {
            if (q == demandeCamera) demandeCamera = null;
        }

        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> retour, FileChooserParams p) {
            if (choixFichier != null) choixFichier.onReceiveValue(null);
            choixFichier = retour;
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
            try { startActivityForResult(Intent.createChooser(i, "Choisir une image"), FICHIER); }
            catch (ActivityNotFoundException e) { choixFichier.onReceiveValue(null); choixFichier = null; return true; }
            return true;
        }
    }

    private void accorder(PermissionRequest q) { q.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}); }

    @Override public void onRequestPermissionsResult(int code, String[] noms, int[] res) {
        if (code != CAMERA || demandeCamera == null) return;
        PermissionRequest q = demandeCamera;
        demandeCamera = null;
        if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) accorder(q);
        else { q.deny(); Toast.makeText(this, "Caméra refusée : saisis le code à la main.", Toast.LENGTH_LONG).show(); }
    }

    @Override protected void onActivityResult(int code, int res, Intent d) {
        if (code != FICHIER || choixFichier == null) return;
        Uri u = res == RESULT_OK && d != null ? d.getData() : null;
        choixFichier.onReceiveValue(u == null ? null : new Uri[]{u});
        choixFichier = null;
    }

    /** Retour : ferme la fenêtre ouverte, sinon la fiche d'un élément, sinon met l'app en arrière-plan. */
    @Override public void onBackPressed() {
        web.evaluateJavascript(
            "(function(){var f=document.querySelector('dialog[open]');if(f){f.close();return 1}"
            + "var r=document.querySelector('#p-elements [aria-label=\"Retour à la liste\"]');if(r&&r.offsetParent){r.click();return 1}return 0})()",
            new ValueCallback<String>() {
                @Override public void onReceiveValue(String v) { if (!"1".equals(v)) moveTaskToBack(true); }
            });
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
