import { describe, expect, it } from "vitest";
import type { DemoState } from "../store";
import { DemoError, makeCtx } from "./ctx";
import { purchasing } from "./purchasing";

function state(): DemoState {
  return {
    version: 1, anchor: "2026-12-01", today: "2026-12-23", rates: { bcv: 200, operative: 250 }, counters: {},
    tables: {
      suppliers: [{ id: "sup-1", name: "Proveedor" }],
      inventory_items: [{ id: "it-1", description: "Aceite", average_cost_ref: 5 }],
      supplier_invoices: [{ id: "inv-1", supplier_id: "sup-1", invoice_number: "F-1", currency: "USD", subtotal_original: 20, tax_original: 0, discount_original: 0, freight_original: 0, total_original: 20 }],
      supplier_invoice_items: [{ id: "sii-1", supplier_invoice_id: "inv-1", line_type: "INVENTORY", inventory_item_id: "it-1", quantity: 2, unit_cost_original: 10, unit_cost_ref: 10, line_total_original: 20, received_quantity: 2 }],
      inventory_movements: [{ id: "mov-1", inventory_item_id: "it-1", quantity_delta: 2, movement_type: "PURCHASE", supplier_receipt_item_id: "sii-1" }],
    },
  };
}

const good = { line_type: "INVENTORY", inventory_item_id: "it-1", description: "Aceite", quantity: 1, unit_cost: 5 };
const bad: [string, Record<string, unknown>, string][] = [
  ["cantidad 0", { quantity: 0 }, "Falta la cantidad en una línea."],
  ["cantidad negativa", { quantity: -1 }, "Falta la cantidad en una línea."],
  ["cantidad NaN", { quantity: "x" }, "Falta la cantidad en una línea."],
  ["costo negativo", { unit_cost: -1 }, "Falta el costo en una línea."],
  ["costo NaN", { unit_cost: "x" }, "Falta el costo en una línea."],
];
const snapshot = (s: DemoState) => JSON.stringify([s.tables.supplier_invoices, s.tables.supplier_invoice_items, s.tables.inventory_movements, s.tables.inventory_items, s.counters]);

describe("compras de la muestra: valida líneas antes de mutar", () => {
  it.each(bad)("purchase_invoice_and_receive con %s en una línea posterior no toca nada", (_n, patch, msg) => {
    const s = state(); const before = snapshot(s);
    const run = () => purchasing.purchase_invoice_and_receive({ p_supplier_id: "sup-1", p_invoice_number: "F-2", p_receive_all: true, p_items: [good, { ...good, ...patch }] }, makeCtx(s));
    expect(run).toThrow(DemoError);
    expect(run).toThrow(msg);
    expect(snapshot(s)).toBe(before);
  });

  it.each(bad)("supplier_invoice_update con %s no revierte ni borra líneas", (_n, patch, msg) => {
    const s = state(); const before = snapshot(s);
    const run = () => purchasing.supplier_invoice_update({ p_invoice_id: "inv-1", p_reason: "corrección", p_items: [good, { ...good, ...patch }] }, makeCtx(s));
    expect(run).toThrow(DemoError);
    expect(run).toThrow(msg);
    expect(snapshot(s)).toBe(before);
  });

  it("con líneas válidas sigue registrando la factura", () => {
    const s = state();
    purchasing.purchase_invoice_and_receive({ p_supplier_id: "sup-1", p_invoice_number: "F-2", p_items: [good, { ...good, quantity: 3 }] }, makeCtx(s));
    const inv = s.tables.supplier_invoices.find(i => i.invoice_number === "F-2")!;
    expect(inv.total_original).toBe(20);
    expect(s.tables.supplier_invoice_items.filter(l => l.supplier_invoice_id === inv.id)).toHaveLength(2);
  });

  it("supplier_invoice_update con líneas válidas reemplaza las líneas", () => {
    const s = state();
    const r = purchasing.supplier_invoice_update({ p_invoice_id: "inv-1", p_reason: "corrección", p_items: [{ ...good, quantity: 4 }] }, makeCtx(s)) as { total_after: number };
    expect(r.total_after).toBe(20);
    expect(s.tables.supplier_invoice_items.filter(l => l.supplier_invoice_id === "inv-1").map(l => l.quantity)).toEqual([4]);
  });
});
