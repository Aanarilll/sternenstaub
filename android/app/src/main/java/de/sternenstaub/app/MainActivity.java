package de.sternenstaub.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Zeigt die Sternenstaub-Seite aus den eingepackten Dateien (assets/site) unter einer erfundenen
 * https-Adresse. Grund: ES-Module (type="module") laden per file:// nicht — so verhält sich die
 * WebView wie ein echter Server. Einzige Netzverbindung: /api/schnuppen → die stündlich von der
 * GitHub Action berechnete Datei. Kein Netz → letzte gute Kopie auf dem Handy → mitgelieferte Kopie.
 */
public class MainActivity extends Activity {

    static final String HOST = "sternenstaub.app.local";
    static final String QUELLE = "https://raw.githubusercontent.com/Aanarilll/sternenstaub/daten/schnuppen.json";

    private WebView web;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setStatusBarColor(Color.BLACK);
        getWindow().setNavigationBarColor(Color.BLACK);

        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(4, 6, 12));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        web.setWebViewClient(new Leser());
        setContentView(web);
        vollbild();

        if (b != null) web.restoreState(b);
        else web.loadUrl("https://" + HOST + "/index.html");
    }

    private void vollbild() {
        WindowInsetsController c = getWindow().getInsetsController();
        if (c != null) {
            c.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hat) {
        super.onWindowFocusChanged(hat);
        if (hat) vollbild();
    }

    @Override
    protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        web.saveState(b);
    }

    @Override
    protected void onPause() { super.onPause(); web.onPause(); }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); }

    @Override
    protected void onDestroy() { web.destroy(); super.onDestroy(); }

    /** Zurück: erst die Seite fragen (Auswahlliste / Bahnansicht schließen), dann Quellen-Seite, dann App zu. */
    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("typeof window.__zurueck==='function' ? window.__zurueck() : false", wert -> {
            if ("true".equals(wert)) return;
            if (web.canGoBack()) web.goBack();
            else finish();
        });
    }

    private class Leser extends WebViewClient {

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (HOST.equals(u.getHost())) return false;
            // fremde Links (Global Meteor Network, Quellen) im Browser öffnen, nicht in der App
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String pfad = u.getPath() == null ? "/" : u.getPath();
            if (pfad.equals("/") ) pfad = "/index.html";
            if (pfad.equals("/api/schnuppen")) return schnuppen();
            try {
                InputStream in = getAssets().open("site" + pfad);
                return antwort(200, "OK", typ(pfad), in, null);
            } catch (IOException e) {
                return antwort(404, "Not Found", "text/plain", new ByteArrayInputStream(new byte[0]), null);
            }
        }
    }

    /** Frische Datei von GitHub; sonst letzte gute Kopie (Kopf X-Ersatzstand); sonst 503 → Seite nimmt ihre Kopie. */
    private WebResourceResponse schnuppen() {
        File kopie = new File(getFilesDir(), "schnuppen.json");
        byte[] neu = null;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(QUELLE).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(15000);
            c.setRequestProperty("User-Agent", "Sternenstaub-App/0.1");
            if (c.getResponseCode() == 200) {
                neu = lies(c.getInputStream());
                String anfang = new String(neu, 0, Math.min(12, neu.length), StandardCharsets.UTF_8);
                // leerer oder kaputter Lauf ersetzt nie die gute Kopie
                if (!anfang.startsWith("{\"quelle\"") || neu.length < 1000) neu = null;
            }
        } catch (Exception ignored) {
            neu = null;
        } finally {
            if (c != null) c.disconnect();
        }
        if (neu != null) {
            try {
                File tmp = new File(getFilesDir(), "schnuppen.json.neu");
                try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(neu); }
                if (!tmp.renameTo(kopie)) { kopie.delete(); tmp.renameTo(kopie); }
            } catch (IOException ignored) { }
            return antwort(200, "OK", "application/json", new ByteArrayInputStream(neu), null);
        }
        if (kopie.exists()) {
            try {
                Map<String, String> k = new HashMap<>();
                k.put("X-Ersatzstand", "1");
                return antwort(200, "OK", "application/json", new FileInputStream(kopie), k);
            } catch (IOException ignored) { }
        }
        return antwort(503, "Service Unavailable", "application/json",
                new ByteArrayInputStream("{\"fehler\":\"keine Daten\"}".getBytes(StandardCharsets.UTF_8)), null);
    }

    private static WebResourceResponse antwort(int code, String text, String typ, InputStream in, Map<String, String> extra) {
        Map<String, String> k = new HashMap<>();
        k.put("Cache-Control", "no-cache");
        if (extra != null) k.putAll(extra);
        String zs = typ.startsWith("text/") || typ.endsWith("json") || typ.endsWith("javascript") ? "utf-8" : null;
        return new WebResourceResponse(typ, zs, code, text, k, in);
    }

    private static byte[] lies(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] p = new byte[16384];
        int n;
        while ((n = in.read(p)) > 0) o.write(p, 0, n);
        in.close();
        return o.toByteArray();
    }

    private static String typ(String pfad) {
        String p = pfad.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        return "application/octet-stream";
    }
}
