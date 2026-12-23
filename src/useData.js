import { useCallback, useEffect, useState } from "react";

/** Loads one API action, optionally again every `every` milliseconds. */
export default function useData(api, action, data, every) {
  const [value, setValue] = useState(null);
  const [error, setError] = useState("");
  const key = JSON.stringify(data || {});
  const load = useCallback(() => api(action, JSON.parse(key)).then((v) => { setValue(v); setError(""); }).catch((e) => setError(e.message)), [action, key]);
  useEffect(() => {
    load();
    if (!every) return;
    const timer = setInterval(() => { if (!document.hidden) load(); }, every);
    return () => clearInterval(timer);
  }, [load]);
  return [value, error, load];
}
