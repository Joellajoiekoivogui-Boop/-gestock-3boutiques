// Pont JavaScript de l'application Android « Caisse Massagui » (caisse ZCS Z108).
// Absent dans un navigateur normal.
export {};

declare global {
  interface AndroidPosBridge {
    showCustomer(): string;
    updateCart(json: string): void;
    printPng(base64: string, copies: number): void;
    openDrawer?(): void;
    lcdTest?(action: string, width: number, height: number): string;
    lcdFormat?(): string;
    setLcdFormat?(format: string): void;
    diagnostic?(): string;
  }

  interface Window {
    AndroidPos?: AndroidPosBridge;
    __androidPrintDone?: (message: string) => void;
  }
}
