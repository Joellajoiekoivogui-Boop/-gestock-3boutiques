package com.massagui.caisse;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.Display;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Caisse Massagui : ouvre le site de caisse en plein écran sur l'écran principal,
 * affiche le panier sur l'écran client (2e écran de la caisse, via Android Presentation)
 * et imprime les reçus sur l'imprimante intégrée (kit ZCS).
 *
 * Le site appelle cette application par l'objet JavaScript « AndroidPos ».
 */
public class MainActivity extends Activity {
    static final String ORIGIN = "https://gestock-3boutiques.vercel.app";
    /** Vraie caisse (connexion demandée la première fois). La démo reste à ORIGIN + "/demo.html". */
    static final String SITE = ORIGIN + "/pos";
    static final String HOST = "gestock-3boutiques.vercel.app";

    private WebView web;
    private CustomerPresentation presentation;
    private DisplayManager displays;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService printQueue = Executors.newSingleThreadExecutor();
    private volatile String lastCart = null;

    private final DisplayManager.DisplayListener displayListener = new DisplayManager.DisplayListener() {
        @Override public void onDisplayAdded(int id) { showCustomer(); }
        @Override public void onDisplayRemoved(int id) {
            if (presentation != null && presentation.getDisplay().getDisplayId() == id) { presentation = null; }
        }
        @Override public void onDisplayChanged(int id) { }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        setupWebView(web);
        web.addJavascriptInterface(new Bridge(), "AndroidPos");
        web.setWebChromeClient(new WebChromeClient()); // alertes JavaScript (messages d'erreur du site)
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (HOST.equals(u.getHost())) return false;
                // Liens externes : ouverts dans le navigateur.
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
        });
        setContentView(web);
        if (savedInstanceState == null) web.loadUrl(SITE); else web.restoreState(savedInstanceState);

        displays = (DisplayManager) getSystemService(DISPLAY_SERVICE);
        displays.registerDisplayListener(displayListener, ui);
        ui.post(this::showCustomer); // l'écran client s'allume dès l'ouverture de l'application
        if (savedInstanceState == null) checkUpdate();
    }

    /**
     * Mise à jour : le site publie /app/version.json. Si une version plus récente
     * existe, on propose de la télécharger (le navigateur télécharge l'APK ;
     * Android demande ensuite d'installer). Sans internet : rien ne se passe.
     */
    private void checkUpdate() {
        printQueue.execute(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(ORIGIN + "/app/version.json").openConnection();
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                c.setUseCaches(false);
                if (c.getResponseCode() != 200) return;
                StringBuilder sb = new StringBuilder();
                try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"))) {
                    String line;
                    while ((line = r.readLine()) != null) sb.append(line);
                }
                JSONObject v = new JSONObject(sb.toString());
                long latest = v.optLong("versionCode", 0);
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                @SuppressWarnings("deprecation")
                long mine = android.os.Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
                if (latest <= mine) return;
                String name = v.optString("versionName", "");
                String notes = v.optString("notes", "");
                String apk = ORIGIN + v.optString("url", "/app/caisse-massagui.apk");
                ui.post(() -> {
                    if (isFinishing()) return;
                    new AlertDialog.Builder(this)
                        .setTitle("Nouvelle version " + name)
                        .setMessage((notes.isEmpty() ? "" : notes + "\n\n")
                            + "Touchez « Télécharger », puis ouvrez le fichier téléchargé pour installer la mise à jour. Vos réglages sont conservés.")
                        .setPositiveButton("Télécharger", (d, w) -> {
                            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(apk))); } catch (Exception ignored) { }
                        })
                        .setNegativeButton("Plus tard", null)
                        .show();
                });
            } catch (Exception ignored) {
                // pas d'internet ou fichier illisible : on réessaiera au prochain démarrage
            }
        });
    }

    static void setupWebView(WebView w) {
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
    }

    /** Affiche l'écran client sur le 2e écran. Renvoie « ok », ou la raison de l'échec. */
    String showCustomer() {
        Display[] list = displays.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION);
        Display target = list.length > 0 ? list[0] : null;
        if (target == null) {
            // Certains écrans clients ne sont pas classés « présentation » : on prend tout autre écran.
            for (Display d : displays.getDisplays()) if (d.getDisplayId() != Display.DEFAULT_DISPLAY) { target = d; break; }
        }
        if (target == null) {
            // Petit écran client piloté par le kit ZCS : format choisi dans « Essais écran client ».
            if (!ZcsLcd.format(this).isEmpty()) { final String cart = lastCart; printQueue.execute(() -> ZcsLcd.showCart(this, cart)); return "lcd"; }
            return "lcd-setup";
        }
        if (presentation != null && presentation.isShowing() && presentation.getDisplay().getDisplayId() == target.getDisplayId()) {
            presentation.push(lastCart);
            return "ok";
        }
        if (presentation != null) { try { presentation.dismiss(); } catch (Exception ignored) { } }
        presentation = new CustomerPresentation(this, target, ORIGIN + "/ecran-client");
        try {
            presentation.show();
        } catch (WindowManager.InvalidDisplayException e) {
            presentation = null;
            return "écran refusé par Android. " + diagnostic();
        }
        return "ok";
    }

    String lastCart() { return lastCart; }

    /** Ce qu'Android et le kit ZCS voient, pour comprendre comment l'écran client est branché. */
    String diagnostic() {
        StringBuilder b = new StringBuilder("Écrans vus par Android : ");
        for (Display d : displays.getDisplays()) {
            android.util.DisplayMetrics m = new android.util.DisplayMetrics();
            d.getRealMetrics(m);
            b.append("[").append(d.getDisplayId()).append(" ").append(d.getName()).append(" ")
             .append(m.widthPixels).append("x").append(m.heightPixels).append(" flags=").append(d.getFlags()).append("] ");
        }
        b.append("· Modèle : ").append(android.os.Build.MANUFACTURER).append(" ").append(android.os.Build.MODEL)
         .append(" (Android ").append(android.os.Build.VERSION.RELEASE).append(")");
        b.append(" · LCD ZCS : ").append(ZcsPrinter.lcdTest());
        b.append(" · Imprimante : ").append(ZcsPrinter.status());
        return b.toString();
    }

    /** Fonctions appelées par le site (JavaScript). */
    class Bridge {
        @JavascriptInterface
        public String showCustomer() {
            final String[] out = { "délai dépassé" };
            final Object lock = new Object();
            ui.post(() -> {
                String r;
                try { r = MainActivity.this.showCustomer(); } catch (Exception e) { r = String.valueOf(e.getMessage()); }
                synchronized (lock) { out[0] = r; lock.notifyAll(); }
            });
            synchronized (lock) { try { lock.wait(8000); } catch (InterruptedException ignored) { } }
            return out[0];
        }

        @JavascriptInterface
        public void updateCart(String json) {
            lastCart = json;
            ui.post(() -> { if (presentation != null && presentation.isShowing()) presentation.push(json); });
            if (presentation == null) printQueue.execute(() -> ZcsLcd.showCart(MainActivity.this, json));
        }

        @JavascriptInterface
        public void printPng(String base64, int copies) {
            printQueue.execute(() -> {
                String result;
                try {
                    byte[] png = Base64.decode(base64, Base64.DEFAULT);
                    Bitmap bmp = BitmapFactory.decodeByteArray(png, 0, png.length);
                    result = bmp == null ? "image du ticket illisible" : ZcsPrinter.print(bmp, Math.max(1, Math.min(5, copies)));
                } catch (Throwable t) {
                    result = t.getClass().getSimpleName() + " : " + t.getMessage();
                }
                final String msg = result;
                ui.post(() -> web.evaluateJavascript("window.__androidPrintDone && window.__androidPrintDone(" + JSONObject.quote(msg) + ")", null));
            });
        }

        /** Diagnostic : écrans vus par Android et état de l'imprimante. */
        /** Essais du petit écran client ZCS : action = main | amount | text | image (avec largeur x hauteur). */
        @JavascriptInterface
        public String lcdTest(String action, int w, int h) { return ZcsLcd.test(action, w, h); }

        @JavascriptInterface
        public String lcdFormat() { return ZcsLcd.format(MainActivity.this); }

        @JavascriptInterface
        public void setLcdFormat(String f) {
            ZcsLcd.setFormat(MainActivity.this, f);
            final String cart = lastCart;
            printQueue.execute(() -> ZcsLcd.showCart(MainActivity.this, cart));
        }

        @JavascriptInterface
        public void openDrawer() { printQueue.execute(ZcsPrinter::openDrawer); }

        @JavascriptInterface
        public String diagnostic() { return MainActivity.this.diagnostic(); }

        @JavascriptInterface
        public String info() {
            try {
                JSONObject o = new JSONObject();
                o.put("app", "1.0");
                JSONArray a = new JSONArray();
                for (Display d : displays.getDisplays()) {
                    android.util.DisplayMetrics m = new android.util.DisplayMetrics();
                    d.getRealMetrics(m);
                    a.put(d.getDisplayId() + " " + d.getName() + " " + m.widthPixels + "x" + m.heightPixels);
                }
                o.put("displays", a);
                o.put("presentationDisplays", displays.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION).length);
                o.put("printer", ZcsPrinter.status());
                return o.toString();
            } catch (Throwable t) {
                return "{\"error\":" + JSONObject.quote(String.valueOf(t)) + "}";
            }
        }
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }

    @Override
    protected void onDestroy() {
        displays.unregisterDisplayListener(displayListener);
        if (presentation != null) { try { presentation.dismiss(); } catch (Exception ignored) { } }
        printQueue.shutdown();
        super.onDestroy();
    }
}
