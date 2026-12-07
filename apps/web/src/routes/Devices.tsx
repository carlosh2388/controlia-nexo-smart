import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  useDeleteDevice,
  useDevices,
  useSendDeviceCommand,
  useSetDeviceHidden,
  isAgentReadOnly,
  type Device,
} from "../api/devices";
import { useDeviceSocket } from "../ws/useDeviceSocket";
import { useAuthStore } from "../store/auth.store";
import { APP_NAME, BUILDING_CONTEXT } from "../config/brand";
import { inferDeviceKind, SECTION_ORDER, type DeviceKindId, type DeviceKindMeta } from "../utils/deviceKind";
import { PROTOCOL_META, PROTOCOL_ORDER } from "../utils/protocol";
import AddDeviceForm from "./AddDeviceForm";
import ImportHomeAssistant from "./ImportHomeAssistant";
import ImportMqtt from "./ImportMqtt";
import ImportBacnet from "./ImportBacnet";
import BuildingView from "./BuildingView";
import Equipos from "./Equipos";
import Gravix from "./Gravix";
import Sedes from "./Sedes";
import ClimateControlPanel from "../components/ClimateControlPanel";
import Automations from "./Automations";
import ToggleSwitch from "../components/ToggleSwitch";
import { StatTile } from "../components/StatTile";
import AgentReadOnlyBadge from "../components/AgentReadOnlyBadge";
import DeviceIconBadge from "../components/DeviceIconBadge";
import SectionHeader from "../components/SectionHeader";
import { SensorReadingInline, SensorReadingPanel } from "../components/SensorReadingCard";
import LiveClock from "../components/LiveClock";
import {
  BuildingIcon,
  ChipLogo,
  EditIcon,
  EyeIcon,
  EyeOffIcon,
  ImportIcon,
  LogoutIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
} from "../components/icons";
import { ToastContainer, useToasts } from "../components/Toast";
import AgenteEstado from "../components/AgenteEstado";
import PestanaIcono, { PESTANA_AYUDA, PESTANA_COLOR } from "../components/PestanaIcono";
import { ROLE_LABEL, TAB_DEFS, useAccess } from "../api/access";
import CentroMando from "./CentroMando";
import GravixGlobal from "../components/asistente/GravixGlobal";
import Usuarios from "./Usuarios";

type View = "centro" | "classic" | "building" | "automations" | "equipos" | "sedes" | "gravix" | "usuarios";
/**
 * Clave de pestaña (permisos en la API) -> vista de esta pantalla. "Agente Go" y "Configuración"
 * ahora son una sola pestaña "Equipos": se ve si el perfil tiene cualquiera de las dos.
 */
const TAB_TO_VIEW: Record<string, View> = {
  centro: "centro",
  operativa: "classic",
  edificio: "building",
  gestion: "automations",
  sedes: "sedes",
  agente: "equipos",
  config: "equipos",
  gravix: "gravix",
  usuarios: "usuarios",
};

const MODO_SEDE = import.meta.env.VITE_GRAVIX_MODO === "sede";
const VISTAS_SEDE = new Set<View>(["equipos", "gravix", "usuarios"]);

function ActionButton({
  onClick,
  title,
  tone,
  children,
}: {
  onClick: () => void;
  title: string;
  tone: "blue" | "red" | "slate";
  children: React.ReactNode;
}) {
  const toneClass = {
    blue: "bg-sky-500/10 text-sky-400 hover:bg-sky-500/20 hover:text-sky-300",
    red: "bg-red-500/10 text-red-400 hover:bg-red-500/20 hover:text-red-300",
    slate: "bg-slate-700/40 text-slate-300 hover:bg-slate-700/70 hover:text-slate-100",
  }[tone];

  return (
    <button
      onClick={onClick}
      title={title}
      className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${toneClass}`}
    >
      {children}
    </button>
  );
}

function StatusDot({ isOn }: { isOn: boolean }) {
  return (
    <span
      className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors ${
        isOn ? "bg-emerald-400 shadow-[0_0_6px_theme(colors.emerald.400)]" : "bg-slate-700"
      }`}
    />
  );
}


// StatTile, PROTOCOL_META/PROTOCOL_ORDER, DeviceIconBadge, SectionHeader y SECTION_ORDER viven en
// archivos compartidos para que AgentDevices.tsx pueda armar exactamente las mismas secciones y
// tarjetas sin importar de este archivo (evita el import circular Devices<->AgentDevices).

function DeviceRow({
  device,
  onToggle,
  onEdit,
  onDelete,
  onHide,
}: {
  device: Device;
  onToggle: (device: Device, next: boolean) => void;
  onEdit: (device: Device) => void;
  onDelete: (device: Device) => void;
  onHide: (device: Device) => void;
}) {
  const isSensor = device.kind === "sensor";
  const isOn = device.state?.state === "on";
  const kind = inferDeviceKind(device.name, device.kind);
  return (
    <div className="group flex items-center justify-between gap-3 border-b border-slate-800/70 py-2.5 last:border-b-0">
      <div className="flex min-w-0 items-center gap-2.5">
        <DeviceIconBadge kind={kind} isOn={isOn} size="sm" />
        <span className="truncate text-sm text-slate-200">{device.name}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {isSensor ? (
          <SensorReadingInline readings={device.state?.readings ?? null} />
        ) : isAgentReadOnly(device) ? (
          <AgentReadOnlyBadge isOn={isOn} />
        ) : (
          <ToggleSwitch checked={isOn} onChange={(next) => onToggle(device, next)} />
        )}
        <div className="flex items-center gap-1.5 opacity-0 transition-opacity group-hover:opacity-100">
          <ActionButton onClick={() => onEdit(device)} title="Editar" tone="blue">
            <EditIcon className="h-5 w-5" />
          </ActionButton>
          <ActionButton onClick={() => onHide(device)} title="Ocultar del panel" tone="slate">
            <EyeOffIcon className="h-5 w-5" />
          </ActionButton>
          <ActionButton onClick={() => onDelete(device)} title="Eliminar" tone="red">
            <TrashIcon className="h-5 w-5" />
          </ActionButton>
        </div>
      </div>
    </div>
  );
}

function GroupCard({
  id,
  title,
  kind,
  members,
  onToggle,
  onEdit,
  onDelete,
  onHide,
}: {
  id: string;
  title: string;
  kind: DeviceKindMeta;
  members: Device[];
  onToggle: (device: Device, next: boolean) => void;
  onEdit: (device: Device) => void;
  onDelete: (device: Device) => void;
  onHide: (device: Device) => void;
}) {
  const groupOn = members.some((m) => m.state?.state === "on");
  return (
    <div
      key={id}
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm transition-colors hover:border-slate-700"
    >
      <div className="mb-3 flex items-center gap-3">
        <DeviceIconBadge kind={kind} isOn={groupOn} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-medium text-slate-100">{title}</h2>
          <p className={`text-xs font-medium uppercase tracking-wide ${kind.accent.text}`}>
            {kind.label} &middot; {members.length} canales
          </p>
        </div>
        <span className="shrink-0 text-xs text-slate-500">{members[0].protocol.toUpperCase()}</span>
      </div>
      <div>
        {members.map((device) => (
          <DeviceRow
            key={device.id}
            device={device}
            onToggle={onToggle}
            onEdit={onEdit}
            onDelete={onDelete}
            onHide={onHide}
          />
        ))}
      </div>
    </div>
  );
}

function DeviceCard({
  device,
  kind,
  onToggle,
  onEdit,
  onDelete,
  onHide,
  onOpenClimate,
}: {
  device: Device;
  kind: DeviceKindMeta;
  onToggle: (device: Device, next: boolean) => void;
  onEdit: (device: Device) => void;
  onDelete: (device: Device) => void;
  onHide: (device: Device) => void;
  onOpenClimate: (device: Device) => void;
}) {
  const isSensor = device.kind === "sensor";
  const isClimate = device.kind === "climate";
  const isOn = device.state?.state === "on";
  const roomTemp = device.state?.readings?.roomTemp as number | undefined;
  const setRoomTemp = device.state?.readings?.setRoomTemp as number | undefined;
  return (
    <div className="group relative rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm transition-all hover:border-slate-700 hover:shadow-lg">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <DeviceIconBadge kind={kind} isOn={!isSensor && isOn} />
          <div className="min-w-0">
            <h2 className="truncate font-medium text-slate-100">{device.name}</h2>
            <p className={`text-xs font-medium uppercase tracking-wide ${kind.accent.text}`}>{kind.label}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!isSensor &&
            !isClimate &&
            (isAgentReadOnly(device) ? (
              <AgentReadOnlyBadge isOn={isOn} />
            ) : (
              <ToggleSwitch checked={isOn} onChange={(next) => onToggle(device, next)} />
            ))}
          {isClimate && (
            <button
              onClick={() => onOpenClimate(device)}
              className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
            >
              Controlar
            </button>
          )}
          <span className="hidden items-center gap-1 group-hover:flex">
            <ActionButton onClick={() => onEdit(device)} title="Editar" tone="blue">
              <EditIcon className="h-4 w-4" />
            </ActionButton>
            <ActionButton onClick={() => onHide(device)} title="Ocultar del panel" tone="slate">
              <EyeOffIcon className="h-4 w-4" />
            </ActionButton>
            <ActionButton onClick={() => onDelete(device)} title="Eliminar" tone="red">
              <TrashIcon className="h-4 w-4" />
            </ActionButton>
          </span>
        </div>
      </div>

      {isSensor ? (
        <SensorReadingPanel
          readings={device.state?.readings ?? null}
          updatedAt={device.state?.updatedAt}
          deviceId={device.id}
          deviceName={device.name}
        />
      ) : isClimate ? (
        <button
          onClick={() => onOpenClimate(device)}
          className="flex w-full items-center justify-between border-t border-slate-800/70 pt-3 text-left text-xs text-slate-500 hover:text-slate-300"
        >
          <span className="flex items-center gap-1.5">
            <StatusDot isOn={isOn} />
            {isOn ? "Encendido" : "Apagado"}
            {device.state?.readings?.mode ? ` · ${device.state.readings.mode}` : ""}
          </span>
          <span className="text-sm font-semibold text-slate-200">
            {roomTemp !== undefined ? `${roomTemp}°C` : "--"}
            {setRoomTemp !== undefined && <span className="ml-1 text-slate-500">→ {setRoomTemp}°C</span>}
          </span>
        </button>
      ) : (
        <div className="flex items-center justify-between border-t border-slate-800/70 pt-3 text-xs text-slate-500">
          <span className="flex items-center gap-1.5">
            <StatusDot isOn={isOn} />
            {isOn ? "Encendido" : "Apagado"}
          </span>
          <span>
            {device.protocol.toUpperCase()} &middot;{" "}
            {device.state?.updatedAt ? new Date(device.state.updatedAt).toLocaleTimeString() : "sin datos"}
          </span>
        </div>
      )}
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className="animate-pulse rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="mb-4 h-4 w-1/3 rounded bg-slate-800" />
      <div className="mb-2.5 h-4 rounded bg-slate-800/70" />
      <div className="h-4 w-2/3 rounded bg-slate-800/70" />
    </div>
  );
}

export default function Devices() {
  const navigate = useNavigate();
  const { data: devices, isLoading, isError } = useDevices();
  const sendCommand = useSendDeviceCommand();
  const deleteDevice = useDeleteDevice();
  const setHidden = useSetDeviceHidden();
  const user = useAuthStore((s) => s.user);
  const clear = useAuthStore((s) => s.clear);
  const [showForm, setShowForm] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showImportMqtt, setShowImportMqtt] = useState(false);
  const [showImportBacnet, setShowImportBacnet] = useState(false);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [climateDeviceId, setClimateDeviceId] = useState<string | null>(null);
  const climateDevice = devices?.find((d) => d.id === climateDeviceId) ?? null;
  const [search, setSearch] = useState("");
  const [showHiddenPanel, setShowHiddenPanel] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Set<DeviceKindId>>(new Set());
  const [viewSel, setView] = useState<View | null>(null);
  // Buscador de la barra superior (lo resuelve Gravix); Ctrl+K lo enfoca.
  const [busquedaGlobal, setBusquedaGlobal] = useState("");
  const busquedaRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (MODO_SEDE) return;
    const atajo = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        busquedaRef.current?.focus();
      }
    };
    document.addEventListener("keydown", atajo);
    return () => document.removeEventListener("keydown", atajo);
  }, []);
  const { toasts, push } = useToasts();
  // Menu por perfil: pestañas que el perfil puede ver y la pantalla con la que abre (Centro de mando).
  const access = useAccess();
  // Gravix de sede (VITE_GRAVIX_MODO=sede): solo las pestañas de la sede; el Centro de mando vive en el central.
  const allowed = useMemo(
    () => new Set((access.data?.tabs ?? []).map((t) => TAB_TO_VIEW[t]).filter((v) => v && (!MODO_SEDE || VISTAS_SEDE.has(v)))),
    [access.data],
  );
  const homeView: View = MODO_SEDE ? "gravix" : TAB_TO_VIEW[access.data?.homeTab ?? "centro"] ?? "centro";
  const view: View = viewSel && allowed.has(viewSel) ? viewSel : homeView;

  useDeviceSocket();

  const { groups, singles, hidden, stats, protocols, sections } = useMemo(() => {
    const query = search.trim().toLowerCase();
    const groupsMap = new Map<string, Device[]>();
    const singles: Device[] = [];
    const hidden: Device[] = [];
    const protocolCounts = new Map<string, number>();
    let on = 0;
    let off = 0;
    let sensors = 0;

    for (const device of devices ?? []) {
      if (device.metadata?.hidden) {
        hidden.push(device);
        continue;
      }
      if (device.kind === "sensor") sensors += 1;
      else if (device.state?.state === "on") on += 1;
      else if (device.state?.state === "off") off += 1;
      protocolCounts.set(device.protocol, (protocolCounts.get(device.protocol) ?? 0) + 1);

      if (query && !device.name.toLowerCase().includes(query)) continue;

      const key = device.metadata?.group?.key;
      if (key) {
        if (!groupsMap.has(key)) groupsMap.set(key, []);
        groupsMap.get(key)!.push(device);
      } else {
        singles.push(device);
      }
    }

    // Orden alfabetico (por el titulo visible de cada tarjeta) en vez del orden de llegada de la API,
    // que es lo que hacia que el panel se viera "todo general" sin ningun criterio.
    const groupTitle = (members: Device[]) => (members[0].metadata?.group?.label || members[0].name).toLowerCase();
    const groups = [...groupsMap.entries()].sort((a, b) => groupTitle(a[1]).localeCompare(groupTitle(b[1]), "es"));
    singles.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase(), "es"));

    const protocols = PROTOCOL_ORDER.filter((key) => protocolCounts.get(key)).map((key) => ({
      key,
      count: protocolCounts.get(key)!,
      ...PROTOCOL_META[key],
    }));

    // Divide el panel en secciones por tipo (Iluminacion, Climatizacion, Sensores, ...) en vez de una
    // sola grilla plana: cada tarjeta de grupo o suelta se clasifica con la misma inferDeviceKind que ya
    // decide su icono/color, y dentro de cada seccion queda ordenada alfabeticamente.
    type SectionItem =
      | { type: "group"; key: string; title: string; kind: DeviceKindMeta; members: Device[] }
      | { type: "single"; device: Device; kind: DeviceKindMeta };

    const bySection = new Map<DeviceKindId, SectionItem[]>();
    const pushItem = (kindId: DeviceKindId, item: SectionItem) => {
      if (!bySection.has(kindId)) bySection.set(kindId, []);
      bySection.get(kindId)!.push(item);
    };

    for (const [key, members] of groups) {
      const title = members[0].metadata?.group?.label || members[0].name;
      const kind = inferDeviceKind(title, members[0].kind);
      pushItem(kind.id, { type: "group", key, title, kind, members });
    }
    for (const device of singles) {
      const kind = inferDeviceKind(device.name, device.kind);
      pushItem(kind.id, { type: "single", device, kind });
    }

    const itemTitle = (item: SectionItem) => (item.type === "group" ? item.title : item.device.name).toLowerCase();
    const itemDeviceCount = (item: SectionItem) => (item.type === "group" ? item.members.length : 1);

    const sections = SECTION_ORDER.filter((id) => bySection.has(id)).map((id) => {
      const items = bySection.get(id)!.sort((a, b) => itemTitle(a).localeCompare(itemTitle(b), "es"));
      return {
        kind: items[0].kind,
        items,
        deviceCount: items.reduce((sum, item) => sum + itemDeviceCount(item), 0),
      };
    });

    return { groups, singles, hidden, stats: { total: on + off + sensors, on, off, sensors }, protocols, sections };
  }, [devices, search]);

  function handleLogout() {
    clear();
    navigate("/login");
  }

  function handleDelete(device: Device) {
    if (confirm(`Eliminar el dispositivo "${device.name}"? Esta accion no se puede deshacer.`)) {
      deleteDevice.mutate(device.id);
    }
  }

  function handleToggle(device: Device, next: boolean) {
    sendCommand.mutate(
      { deviceId: device.id, action: next ? "on" : "off" },
      { onError: () => push(`No se pudo enviar el comando a "${device.name}"`, "error") },
    );
  }

  function handleEdit(device: Device) {
    setShowForm(false);
    setShowImport(false);
    setShowImportMqtt(false);
    setShowImportBacnet(false);
    setEditingDevice(device);
  }

  function handleOpenClimate(device: Device) {
    setClimateDeviceId(device.id);
  }

  function handleHide(device: Device) {
    setHidden.mutate(
      { id: device.id, hidden: true },
      { onSuccess: () => push(`"${device.name}" se oculto del panel`, "success") },
    );
  }

  function handleUnhide(device: Device) {
    setHidden.mutate({ id: device.id, hidden: false });
  }

  function toggleSection(kindId: DeviceKindId) {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(kindId)) next.delete(kindId);
      else next.add(kindId);
      return next;
    });
  }

  const formOpen = showForm || editingDevice !== null;
  const totalVisible = groups.length + singles.length;
  const isEmpty = !isLoading && !isError && totalVisible === 0 && hidden.length === 0;
  const noResults = !isLoading && !isError && totalVisible === 0 && hidden.length > 0 && !showHiddenPanel;
  const agentPendingCount = devices?.filter((d) => d.metadata?.agent?.pendingReview).length ?? 0;

  return (
    <div className="min-h-screen bg-slate-950">
      <header className="encabezado sticky top-0 z-20 border-b border-slate-400/10 backdrop-blur">
        <div aria-hidden="true" className="encabezado-linea h-0.5" />
        <div
          className={`mx-auto flex flex-wrap items-center gap-x-3.5 gap-y-2 px-6 py-3 ${
            view === "building" || view === "gravix" || view === "centro" ? "max-w-[1920px]" : view === "sedes" || view === "usuarios" || view === "equipos" ? "max-w-[1360px]" : "max-w-6xl"
          }`}
        >
          <div className="flex min-w-0 items-center gap-3 pr-1.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-gradient-to-br from-blue-600 to-cyan-400 text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,.14),0_6px_18px_rgba(34,211,238,.28)]">
              <ChipLogo className="h-5 w-5" />
            </div>
            <div className="min-w-0 leading-tight">
              <span className="block truncate text-[17px] font-extrabold tracking-tight text-slate-50">{APP_NAME}</span>
              <span className="block text-[10px] font-semibold uppercase tracking-[.16em] text-slate-400">by SIASA</span>
            </div>
          </div>

          {/* Buscador: la frase la resuelve Gravix (abre la sede, el equipo o la pestaña pedida). Ctrl+K enfoca. */}
          {!MODO_SEDE && <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              const texto = busquedaGlobal.trim();
              if (!texto) return;
              window.dispatchEvent(new CustomEvent("gravix:orden", { detail: { texto } }));
              setBusquedaGlobal("");
            }}
            className="order-last flex min-h-[42px] w-full items-center gap-2.5 rounded-[10px] border border-slate-400/20 bg-slate-900/60 px-3.5 text-sky-300 transition-shadow focus-within:border-sky-400 focus-within:shadow-[0_0_0_4px_rgba(56,189,248,.14)] md:order-none md:w-auto md:max-w-[460px] md:flex-1"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
            <label htmlFor="busqueda-global" className="sr-only">Buscar sede, equipo o pantalla</label>
            <input
              id="busqueda-global"
              ref={busquedaRef}
              type="search"
              value={busquedaGlobal}
              onChange={(e) => setBusquedaGlobal(e.target.value)}
              placeholder="Buscar sede, equipo o inventario…"
              className="min-w-0 flex-1 border-0 bg-transparent text-[13px] text-slate-100 outline-none placeholder:text-slate-500"
            />
            <kbd className="mono hidden rounded-md border border-slate-400/20 bg-slate-400/10 px-1.5 py-0.5 text-[10px] text-slate-300 sm:inline">Ctrl K</kbd>
          </form>}

          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            {/* Edificio y reloj en un mismo recuadro. */}
            <div className="hidden min-h-[42px] items-center rounded-[10px] border border-slate-400/15 bg-slate-900/55 sm:flex">
              <span className="hidden items-center gap-2 px-3.5 text-[13px] xl:flex">
                <BuildingIcon className="h-4 w-4 text-sky-400" />
                <b className="text-slate-50">{BUILDING_CONTEXT.building}</b>
                <span className="text-slate-500">&middot;</span>
                <span className="text-slate-300">{BUILDING_CONTEXT.level}</span>
              </span>
              <span aria-hidden="true" className="hidden h-[22px] w-px bg-slate-400/20 xl:block" />
              <span className="px-3.5">
                <LiveClock />
              </span>
            </div>

            {/* Usuario y Salir. */}
            <div className="flex min-h-[42px] items-center gap-2.5 rounded-[10px] border border-slate-400/15 bg-slate-900/55 px-1.5">
              <span className="hidden items-center gap-2.5 lg:flex">
                <span className="h-8 w-8 rounded-full bg-gradient-to-br from-cyan-400 to-indigo-500 p-0.5" aria-hidden="true">
                  <span className="grid h-full w-full place-items-center rounded-full bg-[#0b1a33] text-[12px] font-bold text-sky-50">
                    {(user?.username ?? "?").slice(0, 2).toUpperCase()}
                  </span>
                </span>
                <span className="flex flex-col pr-1 leading-tight">
                  <b className="text-[13px] text-slate-50">{user?.username}</b>
                  <span className="text-[11px] text-slate-400">{ROLE_LABEL[access.data?.role ?? user?.role ?? ""] ?? user?.role}</span>
                </span>
              </span>
              <button
                onClick={handleLogout}
                className="flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-400/20 px-2.5 text-xs text-slate-300 transition hover:border-sky-400 hover:text-slate-50"
              >
                <LogoutIcon className="h-3.5 w-3.5" />
                Salir
              </button>
            </div>

            <AgenteEstado />
          </div>
        </div>
        {/* Aqui aparece la franja roja si el agente queda inactivo (AgenteEstado). */}
        <div id="aviso-agente" />
      </header>

      <main
        className={`mx-auto p-6 transition-[max-width] duration-300 ${
          view === "building" || view === "gravix" || view === "centro" ? "max-w-[1920px]" : view === "sedes" || view === "usuarios" || view === "equipos" ? "max-w-[1360px]" : "max-w-6xl"
        }`}
      >
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[.12em] text-sky-400">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]" />
              {view === "centro"
                ? "Red IGSS · Centro de mando"
                : view === "usuarios"
                  ? "Administración"
                  : view === "sedes"
                ? "IGSS · Sedes"
                : view === "equipos"
                  ? "Agentes Go · Equipos"
                  : view === "gravix"
                    ? "IGSS Escuintla · Piloto Gravix"
                    : `Edificio ${BUILDING_CONTEXT.building}${view === "building" ? " · Vista de edificio" : ` · ${BUILDING_CONTEXT.level}`}`}
            </p>
            <h1 className="mt-1 text-[26px] font-extrabold leading-tight tracking-tight text-slate-50">
              {view === "centro"
                ? "Energía IGSS"
                : view === "usuarios"
                  ? "Usuarios y permisos"
                  : view === "sedes"
                ? "Monitoreo de sedes"
                : view === "equipos"
                  ? "Gestión de equipos"
                  : view === "gravix"
                    ? "Calidad de energía"
                    : "Panel de dispositivos"}
            </h1>
            {view === "classic" && (
              <p className="text-sm text-slate-500">
                {totalVisible} visible(s){hidden.length > 0 ? ` · ${hidden.length} oculto(s)` : ""}
              </p>
            )}
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3">
            {/* En celular las pestañas pasan a dos lineas en vez de desbordar la pagina. */}
            {/* Pestañas con icono y color propio: al pasar el cursor el icono se anima y aparece qué hay en la pantalla. */}
            <nav aria-label="Pantallas" className="flex max-w-full flex-wrap gap-1 rounded-[14px] border border-slate-400/15 bg-slate-900/60 p-1.5">
              {TAB_DEFS.filter((t, i) => allowed.has(TAB_TO_VIEW[t.key]) && TAB_DEFS.findIndex((o) => TAB_TO_VIEW[o.key] === TAB_TO_VIEW[t.key]) === i).map((t) => {
                const v = TAB_TO_VIEW[t.key];
                const on = view === v;
                const color = PESTANA_COLOR[v];
                const ayuda = v === "equipos" && agentPendingCount > 0 ? `${PESTANA_AYUDA[v]} · ${agentPendingCount} por revisar` : PESTANA_AYUDA[v];
                return (
                  <button
                    key={t.key}
                    onClick={() => setView(v)}
                    aria-current={on ? "page" : undefined}
                    aria-describedby={`tip-${v}`}
                    style={{ ["--c" as string]: `${color}66`, boxShadow: on ? `inset 0 0 0 1px ${color}88, 0 0 20px ${color}33` : undefined }}
                    className={`pestana pestana-${v} relative flex min-h-[44px] items-center gap-2 rounded-[10px] py-0 pl-1.5 pr-3 text-[13px] font-semibold transition-colors ${
                      on ? "bg-slate-400/10 text-white" : "text-slate-300 hover:text-white"
                    }`}
                  >
                    <span
                      className="pestana-tile grid h-[30px] w-[30px] place-items-center rounded-lg"
                      style={{ background: on ? `linear-gradient(135deg, ${color}, ${color}aa)` : `${color}1f`, color: on ? "#0b1220" : color }}
                    >
                      <PestanaIcono vista={v} />
                    </span>
                    {v === "equipos" ? "Equipos" : t.label}
                    {v === "equipos" && agentPendingCount > 0 && (
                      <span className="absolute -right-1 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-extrabold text-slate-950 shadow-[0_0_0_2px_#050b17]">
                        {agentPendingCount}
                      </span>
                    )}
                    <span id={`tip-${v}`} role="tooltip" className="pestana-tip pointer-events-none absolute left-1/2 top-[calc(100%+8px)] z-30 -translate-x-1/2 whitespace-nowrap rounded-lg border border-[#1e3a5f] bg-[#071225] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 shadow-xl shadow-black/50">
                      {ayuda}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>

        {access.isLoading && <p className="py-10 text-center text-sm text-slate-500">Cargando permisos…</p>}
        {access.isError && <p className="py-10 text-center text-sm text-rose-300">No se pudieron cargar los permisos del usuario. Vuelva a iniciar sesión.</p>}
        {view === "centro" && access.data && <CentroMando access={access.data} />}
        {view === "usuarios" && <Usuarios />}
        {view === "automations" && <Automations />}
        {view === "equipos" && <Equipos />}
        {view === "sedes" && <Sedes />}
        {view === "gravix" && <Gravix onOpenConfig={() => setView("equipos")} />}

        {view === "classic" && (
        <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => {
                setShowImport(false);
                setShowImportMqtt(false);
                setShowImportBacnet(false);
                setEditingDevice(null);
                setShowForm((v) => !v);
              }}
              className="flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-500"
            >
              <PlusIcon className="h-3.5 w-3.5" />
              Agregar
            </button>
            <button
              onClick={() => {
                setShowForm(false);
                setShowImportMqtt(false);
                setShowImportBacnet(false);
                setEditingDevice(null);
                setShowImport((v) => !v);
              }}
              className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
            >
              <ImportIcon className="h-3.5 w-3.5" />
              Con Home Assistant
            </button>
            <button
              onClick={() => {
                setShowForm(false);
                setShowImport(false);
                setShowImportBacnet(false);
                setEditingDevice(null);
                setShowImportMqtt((v) => !v);
              }}
              className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
            >
              <ImportIcon className="h-3.5 w-3.5" />
              Sin Home Assistant (MQTT directo)
            </button>
            <button
              onClick={() => {
                setShowForm(false);
                setShowImport(false);
                setShowImportMqtt(false);
                setEditingDevice(null);
                setShowImportBacnet((v) => !v);
              }}
              className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
            >
              <ImportIcon className="h-3.5 w-3.5" />
              Aires acondicionados (BACnet)
            </button>
          </div>
        </div>

        {!isLoading && !isError && stats.total > 0 && (
          <div className={`mb-3 grid gap-3 ${stats.sensors > 0 ? "grid-cols-4 sm:max-w-lg" : "grid-cols-3 sm:max-w-md"}`}>
            <StatTile label="Dispositivos" value={stats.total} tone="slate" />
            <StatTile label="Encendidos" value={stats.on} tone="emerald" />
            <StatTile label="Apagados" value={stats.off} tone="sky" />
            {stats.sensors > 0 && <StatTile label="Sensores" value={stats.sensors} tone="sky" />}
          </div>
        )}

        {!isLoading && !isError && protocols.length > 0 && (
          <div className="mb-6">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-600">Por protocolo</p>
            <div className="grid grid-cols-2 gap-3 sm:max-w-lg sm:grid-cols-3 md:grid-cols-5">
              {protocols.map((p) => (
                <StatTile key={p.key} label={p.label} value={p.count} tone={p.tone} />
              ))}
            </div>
          </div>
        )}

        <div className="mb-6 flex flex-wrap items-center gap-3">
          <div className="relative max-w-xs flex-1">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar dispositivo..."
              className="w-full rounded-lg border border-slate-800 bg-slate-900 py-2 pl-9 pr-3 text-sm text-slate-200 outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30"
            />
          </div>
          {hidden.length > 0 && (
            <button
              onClick={() => setShowHiddenPanel((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-300 hover:bg-slate-800"
            >
              <EyeOffIcon className="h-4 w-4" />
              {showHiddenPanel ? "Ocultar panel de ocultos" : `Ver ocultos (${hidden.length})`}
            </button>
          )}
        </div>

        {showHiddenPanel && hidden.length > 0 && (
          <div className="mb-6 rounded-xl border border-dashed border-slate-700 bg-slate-900/50 p-4">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
              Ocultos del panel principal
            </p>
            {hidden.map((device) => (
              <div key={device.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                <span className="text-slate-400">{device.name}</span>
                <ActionButton onClick={() => handleUnhide(device)} title="Mostrar de nuevo" tone="blue">
                  <EyeIcon className="h-5 w-5" />
                </ActionButton>
              </div>
            ))}
          </div>
        )}

        {showImport && <ImportHomeAssistant onDone={() => setShowImport(false)} />}
        {showImportMqtt && <ImportMqtt onDone={() => setShowImportMqtt(false)} />}
        {showImportBacnet && <ImportBacnet onDone={() => setShowImportBacnet(false)} />}

        {formOpen && (
          <AddDeviceForm
            key={editingDevice?.id ?? "new"}
            device={editingDevice ?? undefined}
            onDone={() => {
              setShowForm(false);
              setEditingDevice(null);
            }}
          />
        )}

        {isError && (
          <p className="mb-4 rounded-lg border border-red-900/50 bg-red-950/40 px-4 py-3 text-sm text-red-400">
            No se pudieron cargar los dispositivos.
          </p>
        )}

        {isEmpty && (
          <div className="rounded-xl border border-dashed border-slate-800 p-10 text-center text-slate-500">
            Aun no tienes dispositivos. Agrega uno manualmente o importa desde Home Assistant.
          </div>
        )}

        {noResults && (
          <div className="rounded-xl border border-dashed border-slate-800 p-10 text-center text-slate-500">
            Sin resultados para &quot;{search}&quot;.
          </div>
        )}

        {isLoading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        )}

        {sections.map((section) => {
          const isCollapsed = collapsedSections.has(section.kind.id);
          return (
            <div key={section.kind.id}>
              <SectionHeader
                kind={section.kind}
                count={section.deviceCount}
                collapsed={isCollapsed}
                onToggle={() => toggleSection(section.kind.id)}
              />
              {!isCollapsed && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {section.items.map((item) =>
                    item.type === "group" ? (
                      <GroupCard
                        key={item.key}
                        id={item.key}
                        title={item.title}
                        kind={item.kind}
                        members={item.members}
                        onToggle={handleToggle}
                        onEdit={handleEdit}
                        onDelete={handleDelete}
                        onHide={handleHide}
                      />
                    ) : (
                      <DeviceCard
                        key={item.device.id}
                        device={item.device}
                        kind={item.kind}
                        onToggle={handleToggle}
                        onEdit={handleEdit}
                        onDelete={handleDelete}
                        onHide={handleHide}
                        onOpenClimate={handleOpenClimate}
                      />
                    ),
                  )}
                </div>
              )}
            </div>
          );
        })}
        </>
        )}

        {view === "building" && <BuildingView />}
      </main>

      {climateDevice && <ClimateControlPanel device={climateDevice} onClose={() => setClimateDeviceId(null)} />}

      {/* Gravix: asistente de voz en todas las pestañas (no en el Gravix de sede). */}
      {!MODO_SEDE && access.data && <GravixGlobal pestana={view} permitidas={allowed} irPestana={setView} />}

      <ToastContainer toasts={toasts} />
    </div>
  );
}
