// Écran client (double écran) : la caisse publie le panier en direct.
// - Ordinateur à 2 écrans : fenêtre /ecran-client, reçoit le panier par BroadcastChannel.
// - Caisse ZCS Z108 (application « Caisse Massagui ») : pont AndroidPos (afficheur LED ou 2e écran Android).
export const DISPLAY_CHANNEL = 'mg-ecran-client';

export type DisplayLine = { id: string; name: string; q: number; price: number };
export type DisplayPayload = {
  type: 'cart';
  lines: DisplayLine[];
  count: number;
  subtotal: number;
  discount: number;
  total: number;
  currency: string;
  /** Vente validée : l'écran client affiche « Merci ». */
  thanks?: boolean;
};

let channel: BroadcastChannel | null = null;
let last: DisplayPayload | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return null;
  if (!channel) {
    channel = new BroadcastChannel(DISPLAY_CHANNEL);
    // Un écran client qui s'ouvre demande le panier actuel.
    channel.onmessage = (e: MessageEvent<{ type?: string }>) => {
      if (e.data?.type === 'hello' && last) channel?.postMessage(last);
    };
  }
  return channel;
}

export function publishCart(payload: DisplayPayload) {
  last = payload;
  getChannel()?.postMessage(payload);
  try {
    window.AndroidPos?.updateCart(JSON.stringify(payload));
  } catch {
    // application Android ancienne
  }
}

/** Ouvre l'écran client. Renvoie un message pour la caisse, ou 'lcd' s'il faut régler l'afficheur LED. */
export async function openCustomerDisplay(): Promise<{ kind: 'ok' | 'info' | 'error' | 'lcd'; message: string }> {
  const pos = window.AndroidPos;
  if (pos) {
    const r = pos.showCustomer();
    if (last) publishCart(last);
    if (r === 'ok') return { kind: 'ok', message: 'Écran client affiché.' };
    if ((r === 'lcd' || r === 'lcd-setup') && pos.lcdTest) return { kind: 'lcd', message: '' };
    return { kind: 'error', message: `L’application n’a pas pu afficher l’écran client : ${r}` };
  }
  getChannel();
  const win = window.open('/ecran-client', 'mg-ecran-client', 'popup,width=1024,height=640');
  if (!win) return { kind: 'error', message: 'Fenêtre bloquée : autorisez les fenêtres pop-up pour ce site, puis réessayez.' };
  try {
    const w = window as unknown as {
      getScreenDetails?: () => Promise<{
        screens: { availLeft: number; availTop: number; availWidth: number; availHeight: number }[];
        currentScreen: unknown;
      }>;
    };
    if (w.getScreenDetails) {
      const sd = await w.getScreenDetails();
      const other = sd.screens.find((s) => s !== sd.currentScreen);
      if (other) {
        win.moveTo(other.availLeft, other.availTop);
        win.resizeTo(other.availWidth, other.availHeight);
        return { kind: 'ok', message: 'Écran client ouvert sur le 2e écran. Touchez « Plein écran » dessus.' };
      }
      return { kind: 'info', message: 'Un seul écran détecté : faites glisser la fenêtre « Écran client » sur le 2e écran.' };
    }
  } catch {
    // autorisation « Gestion des fenêtres » refusée
  }
  return { kind: 'info', message: 'Faites glisser la fenêtre « Écran client » sur le 2e écran, puis touchez « Plein écran ».' };
}

// Afficheur client des caisses ZCS : formats à essayer (le guide du Z108 parle d'un afficheur LED).
export const LCD_TESTS = [
  { label: 'Montant seul : 160 000 (conseillé)', action: 'amount', w: 0, h: 0, use: 'amount' },
  { label: 'Montant seul, si l’afficheur montre 1 600.00', action: 'amount100', w: 0, h: 0, use: 'amount100' },
  { label: 'Écran d’accueil ZCS', action: 'main', w: 0, h: 0, use: '' },
  { label: 'Texte « MASSAGUI 160000 »', action: 'text', w: 0, h: 0, use: '' },
  ...(
    [
      [128, 64],
      [128, 32],
      [160, 128],
      [240, 128],
      [240, 320],
      [320, 240],
      [480, 480],
    ] as const
  ).map(([w, h]) => ({ label: `Image ${w} × ${h}`, action: 'image', w, h, use: `image:${w}x${h}` })),
];
