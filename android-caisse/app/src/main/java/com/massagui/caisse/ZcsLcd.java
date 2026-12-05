package com.massagui.caisse;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;

import com.zcs.base.SmartPosJni;
import com.zcs.sdk.DriverManager;
import com.zcs.sdk.Sys;

import org.json.JSONArray;
import org.json.JSONObject;

import java.lang.reflect.Field;
import java.text.NumberFormat;
import java.util.Locale;

/**
 * Petit écran client des caisses ZCS (piloté par le kit SmartPos, pas par Android).
 * Le kit ne dit pas la taille de l'écran : l'utilisateur choisit le bon format dans
 * « Essais écran client », mémorisé ici. Formats : « amount » (montant seul, fonction ZCS)
 * ou « image:LxH » (image noir et blanc dessinée par l'application).
 */
final class ZcsLcd {
    private static final String PREFS = "ecran-client";
    private static String lastShown = null;

    private ZcsLcd() { }

    // Le guide du Z108 indique un « LED Customer Display » (afficheur à chiffres) : par défaut, on y affiche le montant.
    static String format(Context c) {
        String f = c.getSharedPreferences(PREFS, 0).getString("format", "amount");
        return "off".equals(f) ? "" : f;
    }

    static void setFormat(Context c, String f) {
        SharedPreferences.Editor e = c.getSharedPreferences(PREFS, 0).edit();
        e.putString("format", f == null || f.isEmpty() ? "off" : f);
        e.apply();
        lastShown = null;
    }

    private static Sys sys() {
        DriverManager dm = DriverManager.getInstance();
        Sys s = dm.getBaseSysDevice();
        ZcsPrinter.status(); // initialise le kit (sdkInit) si ce n'est pas déjà fait
        return s;
    }

    /** Accès à la fonction « montant » du kit (non exposée par Sys). */
    private static SmartPosJni jni() throws Exception {
        sys();
        for (Field f : Sys.class.getDeclaredFields()) {
            if (f.getType() == SmartPosJni.class) { f.setAccessible(true); return (SmartPosJni) f.get(null); }
        }
        throw new Exception("fonction montant introuvable");
    }

    /** Essais depuis la page web. Renvoie le code du kit (0 = accepté). */
    static String test(String action, int w, int h) {
        try {
            switch (action) {
                case "main": return "code " + sys().showLcdMainScreen();
                case "amount": return "code " + jni().sdkLCDAmount(160000);
                case "amount100": return "code " + jni().sdkLCDAmount(16000000);
                case "text": return "code " + sys().showStringOnLcd(0, 0, "MASSAGUI 160000", false);
                case "image": return "code " + sys().showBitmapOnLcd(render(w, h, "2x Riz gras au poulet", "Total à payer", 160000, 3), false);
                default: return "action inconnue";
            }
        } catch (Throwable t) {
            return t.getClass().getSimpleName() + " : " + t.getMessage();
        }
    }

    /** Affiche le panier (JSON envoyé par le site) au format choisi. */
    static void showCart(Context c, String json) {
        String f = format(c);
        if (f.isEmpty() || json == null) return;
        try {
            JSONObject m = new JSONObject(json);
            long total = m.optLong("total", 0);
            int count = m.optInt("count", 0);
            JSONArray lines = m.optJSONArray("lines");
            String last = "";
            if (lines != null && lines.length() > 0) {
                JSONObject l = lines.getJSONObject(lines.length() - 1);
                last = l.optInt("q") + "x " + l.optString("name");
            }
            String key = f + "|" + total + "|" + count + "|" + last;
            if (key.equals(lastShown)) return; // rien n'a changé
            lastShown = key;
            if (f.equals("amount") || f.equals("amount100")) {
                // « amount100 » : afficheur qui compte en centimes (les 2 derniers chiffres après la virgule).
                long v = f.equals("amount100") ? total * 100 : total;
                if (count == 0) sys().showLcdMainScreen(); else jni().sdkLCDAmount((int) Math.min(v, Integer.MAX_VALUE));
            } else if (f.startsWith("image:")) {
                String[] wh = f.substring(6).split("x");
                int w = Integer.parseInt(wh[0]), h = Integer.parseInt(wh[1]);
                if (count == 0) sys().showBitmapOnLcd(render(w, h, "", "Bienvenue", -1, 0), false);
                else sys().showBitmapOnLcd(render(w, h, last, "Total à payer", total, count), false);
            }
        } catch (Throwable ignored) {
            lastShown = null;
        }
    }

    /** Image noir et blanc pour le petit écran : dernier article, libellé, gros total. */
    static Bitmap render(int w, int h, String line, String label, long total, int count) {
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(b);
        cv.drawColor(Color.WHITE);
        Paint p = new Paint();
        p.setAntiAlias(false);
        p.setColor(Color.BLACK);
        p.setTypeface(Typeface.DEFAULT_BOLD);
        float pad = Math.max(1, w / 64f);
        // Bordure : aide à voir si l'image tombe juste sur l'écran pendant les essais.
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1);
        cv.drawRect(0, 0, w - 1, h - 1, p);
        p.setStyle(Paint.Style.FILL);
        float small = Math.max(8, h / 6f);
        float y = pad + small;
        if (!line.isEmpty()) { p.setTextSize(small); cv.drawText(ellipsize(p, line, w - 2 * pad), pad, y, p); y += small * 1.1f; }
        p.setTextSize(small);
        cv.drawText(ellipsize(p, label + (count > 0 ? " (" + count + " art.)" : ""), w - 2 * pad), pad, y, p);
        if (total >= 0) {
            String amount = NumberFormat.getIntegerInstance(Locale.FRANCE).format(total).replace(' ', ' ').replace(' ', ' ') + " GNF";
            float big = h - y - pad * 2;
            p.setTextSize(big);
            while (big > 8 && p.measureText(amount) > w - 2 * pad) { big -= 1; p.setTextSize(big); }
            cv.drawText(amount, (w - p.measureText(amount)) / 2f, h - pad * 2, p);
        }
        return b;
    }

    private static String ellipsize(Paint p, String s, float max) {
        if (p.measureText(s) <= max) return s;
        while (s.length() > 1 && p.measureText(s + "…") > max) s = s.substring(0, s.length() - 1);
        return s + "…";
    }
}
