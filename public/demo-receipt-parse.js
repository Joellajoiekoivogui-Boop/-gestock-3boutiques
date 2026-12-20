"use strict";
var MGReceipt = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // scripts/demo-receipt-entry.ts
  var demo_receipt_entry_exports = {};
  __export(demo_receipt_entry_exports, {
    normText: () => normText,
    parseAmount: () => parseAmount,
    parseReceiptText: () => parseReceiptText,
    rowsFromItems: () => rowsFromItems
  });

  // src/lib/pdf-text.ts
  function rowsFromItems(items) {
    const list = items.filter((i) => i.str.trim()).sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
    const rows = [];
    for (const it of list) {
      const row = rows[rows.length - 1];
      if (row && row[0].page === it.page && Math.abs(row[0].y - it.y) <= 2.5) row.push(it);
      else rows.push([it]);
    }
    return rows.map((row) => {
      row.sort((a, b) => a.x - b.x);
      const cells = [];
      let end = -Infinity;
      for (const it of row) {
        const gap = it.x - end;
        if (cells.length && gap < 6) cells[cells.length - 1] += (gap > 1 ? " " : "") + it.str;
        else cells.push(it.str);
        end = it.x + it.w;
      }
      return cells.map((c) => c.trim()).filter(Boolean);
    });
  }

  // src/lib/receipt-parse.ts
  var normText = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s\u00a0\u202f]+/g, " ").trim();
  function parseAmount(text) {
    const t = text.replace(/(GNF|FG|F)\s*$/i, "").replace(/[\s\u00a0\u202f]/g, "").trim();
    if (/^-?\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ""));
    if (/^-?\d+$/.test(t)) return Number(t);
    return null;
  }
  var QTY_PRICE = /^(\d{1,5})\s*[x×X*]\s*([\d\s\u00a0\u202f.,]+?)\s*(?:GNF|FG)?$/;
  var RECEIPT_NO = /\b[A-Z][A-Z0-9]{0,7}-\d{4}-\d{4,8}(?:-M\d{1,3})?\b/;
  var DATE = /\b(\d{2})\/(\d{2})\/(\d{4})(?:\s+(?:à\s+)?(\d{1,2})[:h](\d{2}))?/;
  var LABELS = [
    "recu",
    "recu n",
    "recu no",
    "date",
    "caissier",
    "caissiere",
    "boutique",
    "paiement",
    "mode de paiement",
    "total",
    "sous-total",
    "sous total",
    "remise",
    "statut",
    "rembourse",
    "client",
    "telephone",
    "adresse",
    "scannez pour verifier ce recu",
    "merci de votre visite"
  ];
  var label = (cell) => normText(cell).replace(/[\s:°]+$/, "");
  var isLabel = (cell) => LABELS.includes(label(cell));
  function parseReceiptText(rows, shopNames = []) {
    const out = { receipt: null, dateText: null, at: null, cashier: null, shopName: null, paymentLabel: null, total: null, lines: [] };
    const shops = shopNames.map((n) => ({ n, k: normText(n) }));
    let pendingName = [];
    for (const raw of rows) {
      const cells = raw.map((c) => c.replace(/[\s\u00a0\u202f]+/g, " ").trim()).filter(Boolean);
      if (!cells.length) continue;
      const text = cells.join(" ");
      const first = label(cells[0]);
      if (!out.receipt) {
        const m = text.match(RECEIPT_NO);
        if (m) out.receipt = m[0];
      }
      if (!out.dateText) {
        const d = text.match(DATE);
        if (d) {
          out.dateText = d[0];
          const at2 = new Date(Number(d[3]), Number(d[2]) - 1, Number(d[1]), Number(d[4] ?? 0), Number(d[5] ?? 0));
          if (!Number.isNaN(at2.getTime())) out.at = at2.toISOString();
        }
      }
      const shop = shops.find((s) => normText(text).includes(s.k));
      if (shop && !out.shopName) out.shopName = shop.n;
      const rest = () => cells.slice(1).join(" ").replace(/^:\s*/, "").trim() || null;
      if (first === "caissier" || first === "caissiere") {
        out.cashier = rest();
        pendingName = [];
        continue;
      }
      if (first === "paiement" || first === "mode de paiement") {
        out.paymentLabel = rest();
        pendingName = [];
        continue;
      }
      if (first === "total") {
        out.total = parseAmount(cells.slice(1).join(" ")) ?? out.total;
        pendingName = [];
        continue;
      }
      if (first === "boutique") {
        out.shopName = shops.find((s) => normText(rest() ?? "") === s.k)?.n ?? out.shopName ?? rest();
        pendingName = [];
        continue;
      }
      const at = cells.findIndex((c) => QTY_PRICE.test(c));
      if (at !== -1) {
        const m = cells[at].match(QTY_PRICE);
        const quantity = Number(m[1]);
        const unitPrice = parseAmount(m[2]);
        const before = cells.slice(0, at).join(" ").trim();
        const name = before || pendingName.join(" ").trim();
        const after = cells.slice(at + 1).join(" ");
        if (name && quantity > 0 && unitPrice !== null) {
          out.lines.push({ name, quantity, unitPrice, lineTotal: after ? parseAmount(after) : null });
        }
        pendingName = [];
        continue;
      }
      if (isLabel(cells[0]) || RECEIPT_NO.test(text) || DATE.test(text) || shop || /^[-–—.·*=_ ]+$/.test(text)) {
        pendingName = [];
        continue;
      }
      pendingName = [text];
    }
    return out;
  }
  return __toCommonJS(demo_receipt_entry_exports);
})();
