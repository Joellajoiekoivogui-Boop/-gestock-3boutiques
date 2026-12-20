// Source de public/demo-receipt-parse.js (lecture des reçus PDF dans la démo).
// Régénérer après une modification de src/lib/receipt-parse.ts ou de rowsFromItems :
//   npx esbuild scripts/demo-receipt-entry.ts --bundle --format=iife --global-name=MGReceipt --tsconfig=tsconfig.json --external:pdfjs-dist --outfile=public/demo-receipt-parse.js
export { rowsFromItems } from '@/lib/pdf-text';
export { normText, parseAmount, parseReceiptText } from '@/lib/receipt-parse';
