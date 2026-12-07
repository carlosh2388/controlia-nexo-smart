import { create } from "zustand";

/** Estado de la conexion en tiempo real (WebSocket) con la API; lo muestra el indicador del agente. */
export type EstadoWs = "conectando" | "conectado" | "desconectado";

interface ConexionState {
  ws: EstadoWs;
  /** Desde cuando esta en el estado actual (ms). */
  desde: number;
  setWs: (ws: EstadoWs) => void;
}

export const useConexionStore = create<ConexionState>((set, get) => ({
  ws: "conectando",
  desde: Date.now(),
  setWs: (ws) => {
    if (get().ws !== ws) set({ ws, desde: Date.now() });
  },
}));
