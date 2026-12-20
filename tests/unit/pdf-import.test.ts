import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { extractDemoSales, findReceiptNumbers, importKey, pdfRawText } from '@/lib/sales-pdf-data';

describe('import de PDF quelconques', () => {
  it('relit les ventes cachées dans un PDF de la démo', () => {
    const json = JSON.stringify({ kind: 'mg-ventes-demo', v: 1, sales: [{ no: 'MG-2026-000007', shop: 'np2', pay: 'om', total: 30000, lines: [{ id: 'd1', q: 2, name: 'Coca Fanta', price: 15000 }] }] });
    const b64 = Buffer.from(json, 'utf8').toString('base64').replace(/.{1,76}/g, (m) => `%MG-VENTES-DEMO-1:${m}\n`);
    const sales = extractDemoSales(new TextEncoder().encode(`%PDF-1.3\n%%EOF\n${b64}`));
    expect(sales).toHaveLength(1);
    expect(sales![0]!.lines[0]).toMatchObject({ name: 'Coca Fanta', q: 2 });
    expect(extractDemoSales(new TextEncoder().encode('%PDF-1.3\n%%EOF'))).toBeNull();
  });

  it('trouve les n° de reçu, y compris dans un flux compressé', async () => {
    const stream = deflateSync(Buffer.from('BT /F1 10 Tf (Recu MG-2026-000123) Tj (MG-2026-000124-M1) Tj ET', 'latin1'));
    const pdf = Buffer.concat([
      Buffer.from('%PDF-1.4\n1 0 obj\n<< /Length ' + stream.length + ' /Filter /FlateDecode >>\nstream\n', 'latin1'),
      stream,
      Buffer.from('\nendstream\nendobj\n(MG-2026-000001)\n%%EOF', 'latin1'),
    ]);
    const found = findReceiptNumbers(await pdfRawText(new Uint8Array(pdf)));
    expect(found).toEqual(expect.arrayContaining(['MG-2026-000123', 'MG-2026-000124-M1', 'MG-2026-000001']));
  });

  it('clé d’import stable et au format UUID', async () => {
    const a = await importKey('MG-2026-000007', '2026-12-20T10:00:00Z');
    expect(a).toBe(await importKey('MG-2026-000007', '2026-12-20T10:00:00Z'));
    expect(a).not.toBe(await importKey('MG-2026-000008', '2026-12-20T10:00:00Z'));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
