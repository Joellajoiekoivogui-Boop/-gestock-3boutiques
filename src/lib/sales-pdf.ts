// PDF de la liste des ventes (A4), avec les données cachées pour le ré-import.
// jsPDF est chargé à la demande, dans le navigateur.
import { formatAmount } from '@/lib/format';
import { pdfSafe } from '@/lib/receipt';
import { appendSalesData, saleSubtotal, type PdfSalesPayload } from '@/lib/sales-pdf-data';

export async function buildSalesPdf(payload: PdfSalesPayload): Promise<Uint8Array> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const amount = (v: number) => pdfSafe(formatAmount(v));
  const dt = (iso: string) =>
    pdfSafe(new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }));

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(pdfSafe(payload.title), 14, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(110);
  doc.text(pdfSafe(`Édité le ${dt(payload.exportedAt)} · montants en ${payload.currency} · ${payload.sales.length} vente(s)`), 14, 22);
  doc.setTextColor(0);

  const valid = payload.sales.filter((s) => s.status !== 'cancelled');
  const total = valid.reduce((n, s) => n + s.total, 0);

  autoTable(doc, {
    startY: 27,
    head: [['Reçu', 'Date', 'Boutique', 'Caissier', 'Articles', 'Paiement', 'Statut', 'Total']],
    body: payload.sales.map((s) => [
      pdfSafe(s.receipt),
      dt(s.at),
      pdfSafe(s.shopName),
      pdfSafe(s.cashier),
      pdfSafe(s.lines.map((l) => `${l.quantity} x ${l.name} (${formatAmount(l.unitPrice)})`).join('\n')) +
        (s.discount ? pdfSafe(`\nRemise : -${formatAmount(s.discount)}`) : ''),
      pdfSafe(s.methodLabel),
      pdfSafe(s.statusLabel),
      amount(s.total || saleSubtotal(s.lines) - s.discount),
    ]),
    foot: [['', '', '', '', '', '', pdfSafe('Total (hors annulées)'), amount(total)]],
    styles: { fontSize: 8.5, cellPadding: 1.6, valign: 'top' },
    headStyles: { fillColor: [17, 17, 17], textColor: 255 },
    footStyles: { fillColor: [235, 236, 238], textColor: 0, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [245, 246, 247] },
    columnStyles: { 0: { cellWidth: 34 }, 4: { cellWidth: 82 }, 7: { halign: 'right', cellWidth: 26 } },
    margin: { left: 14, right: 14 },
    didParseCell: (cell) => {
      // Ventes annulées : texte grisé.
      const sale = cell.section === 'body' ? payload.sales[cell.row.index] : null;
      if (sale && sale.status === 'cancelled') cell.cell.styles.textColor = [150, 150, 150];
    },
  });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(130);
    doc.text(pdfSafe(`Page ${i} / ${pages} — fichier ré-importable dans l’application (Ventes › Importer un PDF)`), 14, 203);
  }
  return appendSalesData(doc.output('arraybuffer'), payload);
}

export function downloadBytes(bytes: Uint8Array, name: string, type = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
