// Réglages de l'imprimante thermique, mémorisés sur l'appareil (localStorage).
// Chaque caisse (tablette, Z108, ordinateur) garde ses propres réglages.

export type PrinterKind = 'page' | 'image' | 'bt' | 'zcs';

export type PrintSettings = {
  /** page : impression actuelle du navigateur (reçu HTML) ; image : ticket image par le navigateur ;
   *  bt : Bluetooth direct (617-R58P…) ; zcs : imprimante intégrée de la caisse Z108 (application Android). */
  printer: PrinterKind;
  paper: 58 | 80;
  margin: number; // mm, gauche et droite
  darkness: 'clair' | 'normal' | 'fonce';
  textSize: 'petit' | 'normal' | 'grand';
  bold: boolean;
  logo: boolean;
  showShop: boolean;
  showCashier: boolean;
  qr: boolean;
  qrSize: 'auto' | 'petit' | 'moyen' | 'grand';
  feed: number; // mm d'avance en fin de ticket
  copies: number;
  speed: 'rapide' | 'normal' | 'lent';
  cut: boolean;
  drawer: boolean;
};

export const PRINTER_LABELS: Record<PrinterKind, string> = {
  page: 'Impression du navigateur (reçu standard)',
  image: 'Ticket image par le navigateur (USB / ordinateur)',
  bt: 'Bluetooth direct (617-R58P et similaires)',
  zcs: 'Imprimante intégrée (caisse Z108)',
};

const KEY = 'mg-print-settings';

export function hasAndroidPos(): boolean {
  return typeof window !== 'undefined' && !!window.AndroidPos;
}

export function defaultSettings(): PrintSettings {
  return {
    printer: hasAndroidPos() ? 'zcs' : 'page',
    paper: 58,
    margin: 1,
    darkness: 'normal',
    textSize: 'normal',
    bold: false,
    logo: true,
    showShop: true,
    showCashier: true,
    qr: true,
    qrSize: 'auto',
    feed: 8,
    copies: 1,
    speed: 'normal',
    cut: false,
    drawer: false,
  };
}

const FEED_V2 = 'mg-print-feed-8mm';

export function loadSettings(): PrintSettings {
  const base = defaultSettings();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<PrintSettings>;
    const merged = { ...base, ...saved };
    // Une seule fois : l'ancienne valeur par défaut (10 mm) passe à 8 mm.
    // Ensuite, un 10 choisi à la main est respecté.
    if (!localStorage.getItem(FEED_V2)) {
      localStorage.setItem(FEED_V2, '1');
      if (merged.feed === 10) {
        merged.feed = 8;
        localStorage.setItem(KEY, JSON.stringify(merged));
      }
    }
    // L'imprimante intégrée n'existe que dans l'application Android.
    if (merged.printer === 'zcs' && !hasAndroidPos()) merged.printer = 'page';
    return merged;
  } catch {
    return base;
  }
}

export function saveSettings(settings: PrintSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // stockage indisponible (navigation privée) : réglages pour cette page seulement
  }
}

export function resetSettings(): PrintSettings {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignoré
  }
  return defaultSettings();
}
