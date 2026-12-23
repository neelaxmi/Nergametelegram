/** Small in-memory stand-in for the Firestore calls this project makes. Transactions run one at a time. */
export function fakeFirestore() {
  const store = new Map<string, any>();
  const snap = (path: string) => ({ id: path.split("/")[1], exists: store.has(path), data: () => store.get(path), get: (k: string) => store.get(path)?.[k] });
  type Q = { filters: [string, string, any][]; max: number; order?: [string, string]; after?: string };
  const test = (d: any, [f, op, v]: [string, string, any]) =>
    op === "==" ? d[f] === v : op === "<=" ? typeof d[f] === "number" && d[f] <= v : op === ">=" ? typeof d[f] === "number" && d[f] >= v
      : op === "in" ? v.includes(d[f]) : Array.isArray(d[f]) && d[f].includes(v);
  const query = (col: string, q: Q = { filters: [], max: Infinity }): any => {
    const run = () => {
      let list = [...store].filter(([path, d]) => path.startsWith(col + "/") && q.filters.every((x) => test(d, x)));
      if (q.order) { const [f, dir] = q.order; list.sort(([, a], [, b]) => (a[f] < b[f] ? -1 : a[f] > b[f] ? 1 : 0) * (dir === "desc" ? -1 : 1)); }
      if (q.after) list = list.slice(list.findIndex(([path]) => path === `${col}/${q.after}`) + 1);
      return list.slice(0, q.max).map(([path]) => snap(path));
    };
    return {
      where: (f: string, op: string, v: any) => query(col, { ...q, filters: [...q.filters, [f, op, v]] }),
      limit: (n: number) => query(col, { ...q, max: n }),
      orderBy: (f: string, dir = "asc") => query(col, { ...q, order: [f, dir] }),
      startAfter: (s: any) => query(col, { ...q, after: s.id }),
      count: () => ({ get: async () => ({ data: () => ({ count: run().length }) }) }),
      get: async () => ({ docs: run() }),
    };
  };
  let tail: Promise<unknown> = Promise.resolve();
  const db = {
    collection: (col: string) => ({ ...query(col), doc: (id: string) => ({ id, path: `${col}/${id}`, get: async () => snap(`${col}/${id}`),
      set: async (v: any, o?: { merge?: boolean }) => { store.set(`${col}/${id}`, o?.merge ? { ...store.get(`${col}/${id}`), ...v } : v); } }) }),
    runTransaction: (fn: any) => {
      const run = tail.then(async () => {
        const writes: (() => void)[] = [];
        const read = () => { if (writes.length) throw new Error("Firestore forbids reads after writes"); };
        const result = await fn({
          get: async (ref: any) => { read(); return ref.path ? snap(ref.path) : ref.get(); },
          set: (ref: any, v: any, o?: { merge?: boolean }) => writes.push(() => store.set(ref.path, o?.merge ? { ...store.get(ref.path), ...v } : v)),
          create: (ref: any, v: any) => writes.push(() => { if (store.has(ref.path)) throw new Error(`exists: ${ref.path}`); store.set(ref.path, v); }),
        });
        writes.forEach((w) => w());
        return result;
      });
      tail = run.catch(() => {});
      return run;
    },
  };
  return { db, store };
}
