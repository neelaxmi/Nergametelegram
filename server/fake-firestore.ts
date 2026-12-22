/** Small in-memory stand-in for the Firestore calls this project makes. Transactions run one at a time. */
export function fakeFirestore() {
  const store = new Map<string, any>();
  const snap = (path: string) => ({ id: path.split("/")[1], exists: store.has(path), data: () => store.get(path), get: (k: string) => store.get(path)?.[k] });
  const query = (col: string, filters: [string, string, any][] = [], max = Infinity): any => ({
    where: (f: string, op: string, v: any) => query(col, [...filters, [f, op, v]], max),
    limit: (n: number) => query(col, filters, n),
    get: async () => ({
      docs: [...store].filter(([path, d]) => path.startsWith(col + "/") && filters.every(([f, op, v]) =>
        op === "==" ? d[f] === v : op === "<=" ? typeof d[f] === "number" && d[f] <= v : Array.isArray(d[f]) && d[f].includes(v)))
        .slice(0, max).map(([path]) => snap(path)),
    }),
  });
  let tail: Promise<unknown> = Promise.resolve();
  const db = {
    collection: (col: string) => ({ ...query(col), doc: (id: string) => ({ id, path: `${col}/${id}`, get: async () => snap(`${col}/${id}`) }) }),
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
