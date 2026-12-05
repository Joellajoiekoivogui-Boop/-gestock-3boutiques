package com.massagui.caisse;

import android.graphics.Bitmap;
import android.text.Layout;

import com.zcs.sdk.DriverManager;
import com.zcs.sdk.Printer;
import com.zcs.sdk.SdkResult;
import com.zcs.sdk.Sys;

/**
 * Imprimante thermique intégrée des caisses ZCS (Z108…), par le kit SmartPos de ZCS.
 * Tout est protégé : sur un appareil qui n'est pas une caisse ZCS, on renvoie un message au lieu de planter.
 */
final class ZcsPrinter {
    private static Printer printer;
    private static String initInfo = "";

    private ZcsPrinter() { }

    private static synchronized Printer get() {
        if (printer != null) return printer;
        DriverManager dm = DriverManager.getInstance();
        try {
            Sys sys = dm.getBaseSysDevice();
            if (sys != null) initInfo = "sdkInit=" + sys.sdkInit();
        } catch (Throwable t) {
            initInfo = "sdkInit: " + t.getClass().getSimpleName();
        }
        printer = dm.getPrinter();
        return printer;
    }

    /** Essai de l'écran LCD client du kit ZCS (écran d'accueil). Renvoie le code (0 = réussi). */
    static String lcdTest() {
        try {
            get();
            Sys sys = DriverManager.getInstance().getBaseSysDevice();
            if (sys == null) return "pas de Sys";
            return "code " + sys.showLcdMainScreen();
        } catch (Throwable t) {
            return t.getClass().getSimpleName();
        }
    }

    /** Ouvre le tiroir-caisse branché sur la prise RJ12 de la caisse. */
    static synchronized String openDrawer() {
        try {
            Printer p = get();
            if (p == null) return "imprimante introuvable";
            int r = p.openBox();
            return r == SdkResult.SDK_OK ? "ok" : "code " + r;
        } catch (Throwable t) {
            return t.getClass().getSimpleName() + " : " + t.getMessage();
        }
    }

    static String status() {
        try {
            Printer p = get();
            if (p == null) return "pas d'imprimante (" + initInfo + ")";
            return "état " + p.getPrinterStatus() + " (" + initInfo + ")";
        } catch (Throwable t) {
            return t.getClass().getSimpleName() + " : " + t.getMessage();
        }
    }

    /** Imprime l'image du ticket (largeur 384 points pour le rouleau 58 mm). Renvoie « ok » ou l'erreur. */
    static synchronized String print(Bitmap ticket, int copies) {
        Printer p;
        try {
            p = get();
        } catch (Throwable t) {
            return "imprimante intégrée introuvable (" + t.getClass().getSimpleName() + ")";
        }
        if (p == null) return "imprimante intégrée introuvable (" + initInfo + ")";
        int st = p.getPrinterStatus();
        if (st == SdkResult.SDK_PRN_STATUS_PAPEROUT) return "plus de papier";
        if (st == SdkResult.SDK_PRN_STATUS_TOOHEAT) return "imprimante trop chaude, patientez un peu";
        if (st != SdkResult.SDK_OK) return "imprimante pas prête (code " + st + ")";
        for (int i = 0; i < copies; i++) {
            p.setPrintAppendBitmap(ticket, Layout.Alignment.ALIGN_CENTER);
            int r = p.setPrintStart();
            if (r != SdkResult.SDK_OK) return "erreur d'impression (code " + r + ")";
            if (i < copies - 1) {
                try { Thread.sleep(1500); } catch (InterruptedException ignored) { }
            }
        }
        return "ok";
    }
}
