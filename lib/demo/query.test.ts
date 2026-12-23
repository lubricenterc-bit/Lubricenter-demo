import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DemoState, Row } from "./store";

const h = vi.hoisted(() => ({ state: null as unknown, commit: vi.fn(), notify: vi.fn() }));

vi.mock("./store", () => ({
  getState: async () => h.state,
  commit: h.commit,
  notifyUnavailable: h.notify,
  newId: (_s: unknown, prefix: string) => `${prefix}-nuevo`,
}));
vi.mock("./tables", () => ({
  readTable: (s: DemoState, name: string) => (name === "vista_calculada" ? [{ id: "v1" }] : name in s.tables ? s.tables[name] : null),
  isWritable: (name: string) => name !== "vista_calculada",
}));

import { DemoQuery } from "./query";

const q = (t: string) => new DemoQuery(t);
const ids = (r: { data: unknown }) => (r.data as Row[]).map(x => x.id);
const st = () => h.state as DemoState;

beforeEach(() => {
  h.commit.mockClear();
  h.notify.mockClear();
  h.state = {
    version: 1, anchor: "", today: "2026-01-01", rates: { bcv: 1, operative: 1 }, counters: {},
    tables: {
      customers: [
        { id: 1, name: "Ana Pérez", age: 30, tags: ["vip", "a"], meta: { city: "Cabudare" }, note: null, active: true },
        { id: 2, name: "Beto Gómez", age: 25, tags: ["a"], meta: { city: "Lara" }, note: "hola", active: false },
        { id: 3, name: "Carla Ruiz", age: 40, tags: [], meta: { city: "Cabudare" }, note: "Hola mundo", active: true },
      ],
      vehicles: [
        { id: "v1", customer_id: 1, plate: "AAA" },
        { id: "v2", customer_id: 1, plate: "BBB" },
        { id: "v3", customer_id: 3, plate: "CCC" },
      ],
      orders: [
        { id: "o1", customer_id: 1, total: 10 },
        { id: "o2", customer_id: 2, total: 20 },
      ],
    },
  } satisfies DemoState;
});

describe("filtros", () => {
  it("eq / neq comparan también número contra texto", async () => {
    expect(ids(await q("customers").eq("id", "2"))).toEqual([2]);
    expect(ids(await q("customers").neq("id", 2))).toEqual([1, 3]);
  });
  it("gt, gte, lt, lte", async () => {
    expect(ids(await q("customers").gt("age", 30))).toEqual([3]);
    expect(ids(await q("customers").gte("age", 30))).toEqual([1, 3]);
    expect(ids(await q("customers").lt("age", 30))).toEqual([2]);
    expect(ids(await q("customers").lte("age", 30))).toEqual([1, 2]);
  });
  it("gt ignora valores nulos", async () => {
    expect(ids(await q("customers").gt("note", "a"))).toEqual([2]);
  });
  it("is null / is true", async () => {
    expect(ids(await q("customers").is("note", null))).toEqual([1]);
    expect(ids(await q("customers").is("active", true))).toEqual([1, 3]);
  });
  it("like distingue mayúsculas e ilike no", async () => {
    expect(ids(await q("customers").like("note", "hola%"))).toEqual([2]);
    expect(ids(await q("customers").ilike("note", "hola%"))).toEqual([2, 3]);
    expect(ids(await q("customers").ilike("name", "%RUIZ"))).toEqual([3]);
  });
  it("like escapa caracteres de regex", async () => {
    expect(ids(await q("customers").like("name", "Ana.Pérez"))).toEqual([]);
  });
  it("in con arreglo", async () => {
    expect(ids(await q("customers").in("id", [1, 3]))).toEqual([1, 3]);
  });
  it("contains en arreglo y en objeto, y json por ruta", async () => {
    expect(ids(await q("customers").contains("tags", ["a"]))).toEqual([1, 2]);
    expect(ids(await q("customers").contains("meta", { city: "Lara" }))).toEqual([2]);
    expect(ids(await q("customers").eq("meta->>city", "Cabudare"))).toEqual([1, 3]);
  });
  it("not niega el operador", async () => {
    expect(ids(await q("customers").not("id", "eq", 1))).toEqual([2, 3]);
    expect(ids(await q("customers").not("note", "is", null))).toEqual([2, 3]);
  });
  it("match aplica varios eq", async () => {
    expect(ids(await q("customers").match({ active: true, age: 40 }))).toEqual([3]);
  });
  it("or simple, con not e in", async () => {
    expect(ids(await q("customers").or("id.eq.1,id.eq.2"))).toEqual([1, 2]);
    expect(ids(await q("customers").or("id.not.eq.1,age.gt.100"))).toEqual([2, 3]);
    expect(ids(await q("customers").or("id.in.(1,3)"))).toEqual([1, 3]);
    expect(ids(await q("customers").or("note.is.null"))).toEqual([1]);
  });
  it("or con and anidado", async () => {
    const r = await q("customers").or("and(active.eq.true,age.gt.35),id.eq.2");
    expect(ids(r)).toEqual([2, 3]);
  });
  it("operador desconocido devuelve error", async () => {
    expect(() => q("customers").filter("id", "raro", 1)).toThrow("raro");
  });
  it("filtros encadenados se combinan con AND", async () => {
    expect(ids(await q("customers").eq("active", true).gt("age", 30))).toEqual([3]);
  });
});

describe("orden, rango y límite", () => {
  it("ascendente y descendente", async () => {
    expect(ids(await q("customers").order("age"))).toEqual([2, 1, 3]);
    expect(ids(await q("customers").order("age", { ascending: false }))).toEqual([3, 1, 2]);
  });
  it("nulos: al final en asc y al inicio en desc por omisión; nullsFirst lo cambia", async () => {
    expect(ids(await q("customers").order("note"))).toEqual([3, 2, 1]);
    expect(ids(await q("customers").order("note", { ascending: false }))).toEqual([1, 2, 3]);
    expect(ids(await q("customers").order("note", { nullsFirst: true }))).toEqual([1, 3, 2]);
    expect(ids(await q("customers").order("note", { ascending: false, nullsFirst: false }))).toEqual([2, 3, 1]);
  });
  it("varios órdenes: el primero manda", async () => {
    expect(ids(await q("customers").order("active", { ascending: false }).order("age", { ascending: false }))).toEqual([3, 1, 2]);
  });
  it("foreignTable y referencedTable ordenan la relación anidada", async () => {
    for (const key of ["foreignTable", "referencedTable"] as const) {
      const r = await q("customers").select("id,vehicles(plate)").eq("id", 1).order("plate", { ascending: false, [key]: "vehicles" });
      expect((r.data as Row[])[0].vehicles).toEqual([{ plate: "BBB" }, { plate: "AAA" }]);
    }
  });
  it("range es inclusivo y limit recorta", async () => {
    expect(ids(await q("customers").range(1, 2))).toEqual([2, 3]);
    expect(ids(await q("customers").limit(2))).toEqual([1, 2]);
    expect(ids(await q("customers").range(0, 2).limit(1))).toEqual([1]);
  });
  it("count cuenta antes de paginar y head no devuelve datos", async () => {
    const r = await q("customers").select("*", { count: "exact" }).limit(1);
    expect(r.count).toBe(3);
    expect(r.data).toHaveLength(1);
    const h2 = await q("customers").select("*", { count: "exact", head: true }).eq("active", true);
    expect(h2.data).toBeNull();
    expect(h2.count).toBe(2);
  });
  it("sin count el conteo es null", async () => {
    expect((await q("customers")).count).toBeNull();
  });
});

describe("single / maybeSingle", () => {
  it("single devuelve el objeto", async () => {
    const r = await q("customers").eq("id", 1).single();
    expect(r.error).toBeNull();
    expect((r.data as Row).name).toBe("Ana Pérez");
  });
  it("single sin filas o con varias da PGRST116", async () => {
    const none = await q("customers").eq("id", 99).single();
    expect(none.data).toBeNull();
    expect(none.error?.code).toBe("PGRST116");
    const many = await q("customers").single();
    expect(many.error?.code).toBe("PGRST116");
  });
  it("maybeSingle devuelve null o la primera fila", async () => {
    expect(await q("customers").eq("id", 99).maybeSingle()).toMatchObject({ data: null, error: null });
    expect(((await q("customers").maybeSingle()).data as Row).id).toBe(1);
  });
});

describe("proyecciones", () => {
  it("columnas, alias, rutas json y *", async () => {
    const r = await q("customers").select("id,nombre:name,city:meta->>city").eq("id", 2);
    expect(r.data).toEqual([{ id: 2, nombre: "Beto Gómez", city: "Lara" }]);
    expect((await q("customers").select("*").eq("id", 2).single()).data).toMatchObject({ id: 2, age: 25 });
  });
  it("relación a uno (clave foránea en la fila)", async () => {
    const r = await q("orders").select("id,customers(name)").order("id");
    expect(r.data).toEqual([{ id: "o1", customers: { name: "Ana Pérez" } }, { id: "o2", customers: { name: "Beto Gómez" } }]);
  });
  it("relación a muchos y alias", async () => {
    const r = await q("customers").select("id,autos:vehicles(plate)").eq("id", 1);
    expect(r.data).toEqual([{ id: 1, autos: [{ plate: "AAA" }, { plate: "BBB" }] }]);
  });
  it("relaciones anidadas", async () => {
    const r = await q("orders").select("id,customers(name,vehicles(plate))").eq("id", "o1");
    expect(r.data).toEqual([{ id: "o1", customers: { name: "Ana Pérez", vehicles: [{ plate: "AAA" }, { plate: "BBB" }] } }]);
  });
  it("relación sin coincidencia da null o arreglo vacío", async () => {
    st().tables.orders = [{ id: "o9", customer_id: 77 }];
    expect((await q("orders").select("id,customers(name)")).data).toEqual([{ id: "o9", customers: null }]);
    expect((await q("customers").select("id,vehicles(plate)").eq("id", 2)).data).toEqual([{ id: 2, vehicles: [] }]);
  });
  it("!inner descarta filas sin relación; sin él se conservan", async () => {
    const inner = await q("customers").select("id,vehicles!inner(plate)").order("id");
    expect(ids(inner)).toEqual([1, 3]);
    const left = await q("customers").select("id,vehicles(plate)");
    expect(ids(left)).toEqual([1, 2, 3]);
  });
  it("pista de clave foránea (tabla_columna_id_fkey)", async () => {
    const r = await q("vehicles").select("id,dueno:customers!vehicles_customer_id_fkey(name)").eq("id", "v3");
    expect(r.data).toEqual([{ id: "v3", dueno: { name: "Carla Ruiz" } }]);
  });
});

describe("errores y escritura", () => {
  it("leer una tabla inexistente da DEMO_NO_DISPONIBLE y avisa", async () => {
    const r = await q("no_existe").select("*");
    expect(r.data).toBeNull();
    expect(r.error?.code).toBe("DEMO_NO_DISPONIBLE");
    expect(h.notify).toHaveBeenCalledWith("no_existe");
  });
  it("escribir en una vista calculada se rechaza sin tocar nada", async () => {
    for (const w of [q("vista_calculada").insert({ a: 1 }), q("vista_calculada").update({ a: 1 }), q("vista_calculada").delete(), q("vista_calculada").upsert({ a: 1 })]) {
      const r = await w;
      expect(r.error?.code).toBe("DEMO_NO_DISPONIBLE");
      expect(r.data).toBeNull();
    }
    expect(h.notify).toHaveBeenCalledTimes(4);
    expect(h.commit).not.toHaveBeenCalled();
  });
  it("leer una vista calculada sí funciona", async () => {
    expect(ids(await q("vista_calculada"))).toEqual(["v1"]);
  });
  it("insert con select devuelve la fila con id", async () => {
    const r = await q("customers").insert({ name: "Dani" }).select("id,name").single();
    expect(r.data).toEqual({ id: "cust-nuevo", name: "Dani" });
    expect(st().tables.customers).toHaveLength(4);
    expect(h.commit).toHaveBeenCalled();
  });
  it("update y delete afectan solo las filas filtradas", async () => {
    const u = await q("customers").update({ age: 99 }).eq("id", 2);
    expect(u).toMatchObject({ data: null, error: null, status: 204 });
    expect(st().tables.customers[1].age).toBe(99);
    await q("customers").delete().eq("id", 1);
    expect(st().tables.customers.map(c => c.id)).toEqual([2, 3]);
  });
  it("upsert actualiza por onConflict o inserta", async () => {
    await q("customers").upsert({ id: 1, name: "Nueva" });
    await q("customers").upsert({ id: 10, name: "Otra" });
    const rows = st().tables.customers;
    expect(rows).toHaveLength(4);
    expect(rows[0].name).toBe("Nueva");
  });
});
