// Envoi du ticket image à l'imprimante choisie.
import { ticketCanvas, type TicketData } from './ticket';
import type { PrintSettings } from './settings';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ───────── Bluetooth direct (Web Bluetooth : Chrome sur Android ou ordinateur) ─────────
type BtChar = {
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValueWithResponse?: (d: Uint8Array) => Promise<void>;
  writeValue?: (d: Uint8Array) => Promise<void>;
  writeValueWithoutResponse: (d: Uint8Array) => Promise<void>;
};
type BtDevice = {
  name?: string;
  gatt: {
    connected: boolean;
    connect(): Promise<{ getPrimaryServices(): Promise<{ getCharacteristics(): Promise<BtChar[]> }[]> }>;
    disconnect(): void;
  };
};
type NavigatorBt = { bluetooth?: { requestDevice(o: unknown): Promise<BtDevice> } };

// Services Bluetooth les plus courants sur les imprimantes thermiques génériques.
const BT_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000fee7-0000-1000-8000-00805f9b34fb',
];
const SPEED = { rapide: { chunk: 180, pause: 60 }, normal: { chunk: 180, pause: 140 }, lent: { chunk: 20, pause: 300 } } as const;

export const bt: { device: BtDevice | null; char: BtChar | null; name: string; chunk: number | null } = {
  device: null,
  char: null,
  name: '',
  chunk: null,
};

export function bluetoothAvailable(): boolean {
  return typeof navigator !== 'undefined' && !!(navigator as NavigatorBt).bluetooth;
}

export async function btConnect(): Promise<BtChar> {
  if (bt.char && bt.device?.gatt.connected) return bt.char;
  const nav = navigator as NavigatorBt;
  if (!nav.bluetooth) throw new Error('NO_BLUETOOTH');
  if (!bt.device) bt.device = await nav.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICES });
  bt.name = bt.device.name || 'Imprimante';
  const server = await bt.device.gatt.connect();
  for (const service of await server.getPrimaryServices()) {
    for (const c of await service.getCharacteristics()) {
      if (c.properties.write || c.properties.writeWithoutResponse) {
        bt.char = c;
        return c;
      }
    }
  }
  throw new Error('NO_WRITE');
}

export function btForget() {
  try {
    bt.device?.gatt.disconnect();
  } catch {
    // déjà déconnectée
  }
  bt.device = null;
  bt.char = null;
  bt.name = '';
  bt.chunk = null;
}

type Part = { bytes: Uint8Array; pause: number };

// Image → commandes raster ESC/POS (GS v 0), en bandes de 24 lignes.
export function canvasToParts(cv: HTMLCanvasElement, S: PrintSettings): Part[] {
  const W = cv.width;
  const H = cv.height;
  const wb = W / 8;
  const px = cv.getContext('2d')!.getImageData(0, 0, W, H).data;
  const pause = (SPEED[S.speed] ?? SPEED.normal).pause;
  const parts: Part[] = [{ bytes: new Uint8Array([0x1b, 0x40]), pause: 50 }];
  if (S.drawer) parts.push({ bytes: new Uint8Array([0x1b, 0x70, 0, 25, 250]), pause: 100 });
  for (let copy = 0; copy < Math.max(1, Math.min(5, S.copies)); copy++) {
    for (let y0 = 0; y0 < H; y0 += 24) {
      const h = Math.min(24, H - y0);
      const band = new Uint8Array(8 + wb * h);
      band.set([0x1d, 0x76, 0x30, 0, wb & 255, wb >> 8, h, 0]);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < W; x++) if ((px[((y0 + y) * W + x) * 4] ?? 255) < 128) {
          const at = 8 + y * wb + (x >> 3);
          band[at] = (band[at] ?? 0) | (0x80 >> (x & 7));
        }
      parts.push({ bytes: band, pause });
    }
    if (S.cut) parts.push({ bytes: new Uint8Array([0x1d, 0x56, 0x01]), pause: 300 });
  }
  return parts;
}

async function btWrite(c: BtChar, parts: Part[], S: PrintSettings, onProgress?: (pct: number) => void) {
  const withResp = c.properties.write && !!(c.writeValueWithResponse || c.writeValue);
  const send = (chunk: Uint8Array) =>
    withResp
      ? c.writeValueWithResponse
        ? c.writeValueWithResponse(chunk)
        : c.writeValue!(chunk)
      : c.writeValueWithoutResponse(chunk);
  const total = parts.reduce((n, x) => n + x.bytes.length, 0);
  let done = 0;
  let size = bt.chunk || (SPEED[S.speed] ?? SPEED.normal).chunk;
  for (const part of parts) {
    const data = part.bytes;
    for (let i = 0; i < data.length; ) {
      const chunk = data.slice(i, i + size);
      try {
        await send(chunk);
      } catch (e) {
        // Paquets refusés : on passe à 20 octets (taille minimale garantie en Bluetooth basse énergie).
        if (size > 20) {
          size = 20;
          bt.chunk = 20;
          continue;
        }
        throw e;
      }
      i += chunk.length;
      done += chunk.length;
      await sleep(withResp ? 5 : size > 20 ? 40 : 20);
    }
    if (part.pause) await sleep(part.pause);
    onProgress?.(Math.round((done / total) * 100));
  }
}

// ───────── Ticket image par la fenêtre d'impression du navigateur ─────────
async function printImage(cv: HTMLCanvasElement | HTMLCanvasElement[], S: PrintSettings) {
  const mm = S.paper === 80 ? 72 : 48;
  document.getElementById('thermal-frame')?.remove();
  const frame = document.createElement('iframe');
  frame.id = 'thermal-frame';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  // Plusieurs tickets (un par personne) : une seule fenêtre d'impression.
  const list = Array.isArray(cv) ? cv : [cv];
  const images = list.map((c) => c.toDataURL('image/png'));
  // Hauteur de page EXACTE en mm : « 58mm auto » n'est pas une valeur valable
  // pour @page (le navigateur l'ignore et envoie une page A4/Letter, que le
  // service d'impression Android réduit ou coupe — le QR, en bas, disparaissait).
  const pageMm = Math.ceil(Math.max(...list.map((c) => (c.height * mm) / c.width))) + 2;
  const copies = images
    .flatMap((src) => Array.from({ length: Math.max(1, Math.min(5, S.copies)) }, () => `<img src="${src}" alt="">`))
    .join('');
  const doc = frame.contentWindow!.document;
  doc.open();
  doc.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Reçu</title><style>
    @page { size: ${S.paper}mm ${pageMm}mm; margin: 0; }
    html, body { margin: 0; padding: 0; background: #fff; }
    img { display: block; width: ${mm}mm; height: auto; margin: 0 auto; image-rendering: pixelated; page-break-after: always; }
  </style></head><body>${copies}</body></html>`);
  doc.close();
  const pending = [...doc.images]
    .filter((im) => !im.complete)
    .map((im) => new Promise((r) => { im.onload = im.onerror = r; }));
  await Promise.race([Promise.all(pending), sleep(3000)]);
  frame.contentWindow!.focus();
  frame.contentWindow!.print();
}

// ───────── Imprimante intégrée de la caisse Z108 (application Android + kit ZCS) ─────────
function printZcs(cv: HTMLCanvasElement, S: PrintSettings): Promise<void> {
  const pos = window.AndroidPos;
  if (!pos) return Promise.reject(new Error('Ouvrez l’application « Caisse Massagui » sur la caisse Z108.'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('l’imprimante ne répond pas')), 30000);
    window.__androidPrintDone = (msg) => {
      clearTimeout(timer);
      if (msg === 'ok') {
        if (S.drawer) pos.openDrawer?.();
        resolve();
      } else reject(new Error(msg));
    };
    pos.printPng(cv.toDataURL('image/png').split(',')[1] ?? '', Math.max(1, Math.min(5, S.copies)));
  });
}

/** Envoie une image de ticket déjà dessinée à l'imprimante choisie. */
export async function printCanvas(cv: HTMLCanvasElement, S: PrintSettings, onProgress?: (pct: number) => void) {
  if (S.printer === 'zcs') return printZcs(cv, S);
  if (S.printer === 'bt') {
    const c = await btConnect();
    try {
      await btWrite(c, canvasToParts(cv, S), S, onProgress);
    } catch (e) {
      bt.char = null;
      throw e;
    }
    return;
  }
  return printImage(cv, S);
}

/**
 * Plusieurs tickets à la suite (ex. un ticket de piscine par personne) :
 * une seule fenêtre d'impression par le navigateur ; le tiroir ne s'ouvre qu'une fois.
 */
export async function printCanvases(list: HTMLCanvasElement[], S: PrintSettings) {
  if (list.length === 0) return;
  if (S.printer !== 'zcs' && S.printer !== 'bt') return printImage(list, S);
  for (let i = 0; i < list.length; i++) await printCanvas(list[i]!, i === 0 ? S : { ...S, drawer: false });
}

/** Imprime le ticket avec l'imprimante choisie (sauf « page », géré par la page du reçu). */
export async function printTicket(t: TicketData, S: PrintSettings, onProgress?: (pct: number) => void) {
  return printCanvas(await ticketCanvas(t, S), S, onProgress);
}

/** Message d'erreur compréhensible pour la caisse. */
export function printErrorMessage(e: unknown): string | null {
  const err = e as { name?: string; message?: string };
  if (err?.name === 'NotFoundError') return null; // liste Bluetooth fermée sans choisir
  // Impression automatique : Chrome exige un toucher pour choisir l'imprimante Bluetooth la première fois.
  if (err?.name === 'SecurityError') return 'Touchez « Imprimer » pour choisir l’imprimante Bluetooth (la première fois seulement).';
  if (err?.message === 'NO_BLUETOOTH')
    return 'Ce navigateur ne peut pas parler à une imprimante Bluetooth. Utilisez Chrome sur Android ou sur ordinateur (pas Safari sur iPhone).';
  if (err?.message === 'NO_WRITE') {
    btForget();
    return 'Cet appareil Bluetooth n’accepte pas l’impression. Choisissez l’imprimante (souvent nommée « Printer », « MPT » ou « BlueTooth Printer »).';
  }
  return `Impression impossible : ${err?.message ?? String(e)}. Vérifiez que l’imprimante est allumée, chargée, avec du papier.`;
}
