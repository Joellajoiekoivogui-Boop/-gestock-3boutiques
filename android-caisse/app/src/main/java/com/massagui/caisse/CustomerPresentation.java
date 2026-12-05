package com.massagui.caisse;

import android.app.Presentation;
import android.content.Context;
import android.os.Bundle;
import android.view.Display;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

/** Écran client : la page « /ecran-client » du site, affichée sur le 2e écran de la caisse. */
class CustomerPresentation extends Presentation {
    private final String url;
    private final MainActivity owner;
    private WebView web;
    private boolean loaded = false;

    CustomerPresentation(MainActivity owner, Display display, String url) {
        super(owner, display);
        this.owner = owner;
        this.url = url;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Context ctx = getContext();
        web = new WebView(ctx);
        MainActivity.setupWebView(web);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String u) {
                loaded = true;
                // Pas de bouton « Plein écran » ici : l'écran client est déjà plein écran.
                view.evaluateJavascript("(function(){var b=document.getElementById('cd-full');if(b)b.style.display='none';})()", null);
                push(owner.lastCart());
            }
        });
        setContentView(web);
        web.loadUrl(url);
    }

    void push(String json) {
        if (web == null || !loaded || json == null) return;
        web.evaluateJavascript("window.__fromCaisse && window.__fromCaisse(" + JSONObject.quote(json) + ")", null);
    }
}
