/**
 * Icono, color y ayuda de cada pestaña del encabezado (por vista de Devices.tsx). La animacion al
 * pasar el cursor esta en index.css (.pestana-<vista>:hover .pestana-ico).
 */
const TRAZO: Record<string, string> = {
  centro: "M3 12h4l3-8 4 16 3-8h4",
  classic: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  building: "M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1",
  automations: "M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M6 18l2-2M16 8l2-2M12 9a3 3 0 100 6 3 3 0 000-6z",
  sedes: "M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11zM12 8a2 2 0 100 4 2 2 0 000-4z",
  equipos: "M6 6h12v12H6zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4",
  gravix: "M13 2L4 14h7l-1 8 9-12h-7z",
  usuarios: "M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 3a4 4 0 100 8 4 4 0 000-8zM22 21v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8",
};

export const PESTANA_COLOR: Record<string, string> = {
  centro: "#22d3ee",
  classic: "#38bdf8",
  building: "#818cf8",
  automations: "#a78bfa",
  sedes: "#34d399",
  equipos: "#fbbf24",
  gravix: "#facc15",
  usuarios: "#f472b6",
};

export const PESTANA_AYUDA: Record<string, string> = {
  centro: "Mapa, sedes en 3D, alarmas y analítica de toda la red",
  classic: "Luces, aires y sensores del edificio",
  building: "Plano 3D del edificio por áreas",
  automations: "Automatizaciones y horarios",
  sedes: "Cadena de frío, bombeo y calderas",
  equipos: "Descubrir, protocolos, topología y agentes",
  gravix: "Historial, huecos y directo vs EBO",
  usuarios: "Roles y permisos (solo administradores)",
};

export default function PestanaIcono({ vista }: { vista: string }) {
  return (
    <svg className="pestana-ico" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={TRAZO[vista] ?? TRAZO.classic} />
    </svg>
  );
}
