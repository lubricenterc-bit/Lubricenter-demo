import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import seed from "./seed/seed.json";
import { RESERVE_SIZE, reserveId } from "./static-ids";
import type { DemoState } from "./store";

const TODAY = "2026-12-23";
const baseState = (over: Partial<DemoState> = {}): DemoState => ({
  version: seed.version, anchor: seed.anchor, today: "2026-12-20", rates: { bcv: 1, operative: 1 },
  tables: { orders: [{ id: "o1", date: "2026-12-20", created_at: "2026-12-20T15:30:00.000Z", note: "2026-13-45" }] },
  counters: {}, ...over,
});

let storage: Map<string, string>;
async function loadStore(saved?: unknown) {
  storage = new Map();
  if (saved !== undefined) storage.set("lc-demo:v1", typeof saved === "string" ? saved : JSON.stringify(saved));
  vi.stubGlobal("window", {
    location: { search: "" },
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    },
    dispatchEvent: () => true,
  });
  vi.resetModules();
  return import("./store");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T16:00:00Z`)); // mediodía en Caracas
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("isValidDay", () => {
  it("acepta solo días reales AAAA-MM-DD", async () => {
    const { isValidDay } = await loadStore();
    expect(isValidDay("2026-12-23")).toBe(true);
    expect(isValidDay("2024-02-29")).toBe(true);
    for (const v of ["2026-02-30", "2026-13-01", "ayer", "", "2026-12-23T00:00:00Z", undefined, null, 20261223]) expect(isValidDay(v)).toBe(false);
  });
});

describe("shiftSaved", () => {
  it("corre fechas y marcas de tiempo los días transcurridos", async () => {
    const { shiftSaved } = await loadStore();
    const out = shiftSaved(baseState(), TODAY);
    expect(out.today).toBe(TODAY);
    expect(out.tables.orders[0]).toEqual({ id: "o1", date: "2026-12-23", created_at: "2026-12-23T15:30:00.000Z", note: "2026-13-45" });
  });

  it("devuelve lo mismo si ya es de hoy", async () => {
    const { shiftSaved } = await loadStore();
    const s = baseState({ today: TODAY });
    expect(shiftSaved(s, TODAY)).toBe(s);
  });
});

describe("getState", () => {
  it("usa lo guardado con fecha válida anterior y lo desplaza", async () => {
    const { getState } = await loadStore(baseState());
    const s = await getState();
    expect(s.today).toBe(TODAY);
    expect(s.tables.orders).toHaveLength(1);
    expect(s.tables.orders[0].date).toBe("2026-12-23");
  });

  it.each([
    ["inválida", "no-es-fecha"],
    ["imposible", "2026-02-30"],
    ["ausente", undefined],
    ["de otro tipo", 12345],
  ])("descarta lo guardado con today %s y carga la semilla", async (_label, today) => {
    const saved = { ...baseState(), today };
    const { getState } = await loadStore(saved);
    const s = await getState();
    expect(s.today).toBe(TODAY);
    expect(s.anchor).toBe(seed.anchor);
    expect(s.tables.orders.length).toBeGreaterThan(1);
    expect(s.tables.orders.some(o => o.id === "o1")).toBe(false);
  });

  it("descarta JSON dañado sin lanzar", async () => {
    const { getState } = await loadStore("{no es json");
    await expect(getState()).resolves.toMatchObject({ today: TODAY, anchor: seed.anchor });
  });
});

describe("newId", () => {
  it("toma el primer ID libre de la reserva", async () => {
    const { newId } = await loadStore();
    const s = baseState({ tables: { orders: [{ id: reserveId("orders", 1) }, { id: reserveId("orders", 2) }] } });
    expect(newId(s, "ord", "orders")).toBe(reserveId("orders", 3));
    expect(newId(baseState({ tables: {} }), "cus", "customers")).toBe(reserveId("customers", 1));
  });

  it("cae al contador cuando la reserva se agota o no hay entidad", async () => {
    const { newId } = await loadStore();
    const full = Array.from({ length: RESERVE_SIZE.suppliers }, (_, i) => ({ id: reserveId("suppliers", i + 1) }));
    const s = baseState({ tables: { suppliers: full } });
    expect(newId(s, "sup", "suppliers")).toBe("sup-x0001");
    expect(newId(s, "sup")).toBe("sup-x0002");
    expect(newId(s, "pay")).toBe("pay-x0001");
  });
});
