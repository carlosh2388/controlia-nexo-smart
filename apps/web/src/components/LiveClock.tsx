import { useEffect, useState } from "react";

const WEEKDAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Reloj del encabezado: hora con segundos (los dos puntos parpadean) y la fecha debajo. */
export default function LiveClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1_000);
    return () => clearInterval(id);
  }, []);

  const p = (n: number) => String(n).padStart(2, "0");

  return (
    <div className="text-right leading-tight">
      <div className="font-mono text-sm font-semibold tabular-nums text-slate-50">
        {p(now.getHours())}:{p(now.getMinutes())}
        <span className="reloj-puntos text-sky-400">:</span>
        {p(now.getSeconds())}
      </div>
      <div className="text-[10px] text-slate-400">
        {WEEKDAYS[now.getDay()]} {now.getDate()} {MONTHS[now.getMonth()]} {now.getFullYear()}
      </div>
    </div>
  );
}
