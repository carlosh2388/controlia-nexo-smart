/**
 * Freno contra fuerza bruta en el inicio de sesion (en memoria, sin dependencias).
 *
 * Cuenta los intentos FALLIDOS por usuario y por IP dentro de una ventana. Al llegar al maximo,
 * esa llave queda bloqueada hasta que pase la ventana completa desde el primer fallo. Un inicio de
 * sesion correcto limpia el contador del usuario y de la IP.
 *
 * Es por proceso: si algun dia la API corre en varias replicas, pasar esto a Redis.
 */
export interface LimiteLogin {
  maxFallos: number;
  ventanaMs: number;
}

interface Registro {
  fallos: number;
  desde: number;
}

export class LoginLimiter {
  private readonly registros = new Map<string, Registro>();

  constructor(
    private readonly limite: LimiteLogin = { maxFallos: 5, ventanaMs: 15 * 60_000 },
    private readonly ahora: () => number = Date.now,
  ) {}

  private llaves(usuario: string, ip: string) {
    return [`u:${usuario.trim().toLowerCase()}`, `ip:${ip}`];
  }

  private vigente(llave: string): Registro | null {
    const r = this.registros.get(llave);
    if (!r) return null;
    if (this.ahora() - r.desde >= this.limite.ventanaMs) {
      this.registros.delete(llave);
      return null;
    }
    return r;
  }

  /** Segundos que faltan para poder intentar de nuevo; 0 si puede intentar ya. */
  esperaSegundos(usuario: string, ip: string): number {
    let espera = 0;
    for (const llave of this.llaves(usuario, ip)) {
      const r = this.vigente(llave);
      if (r && r.fallos >= this.limite.maxFallos) {
        espera = Math.max(espera, Math.ceil((r.desde + this.limite.ventanaMs - this.ahora()) / 1000));
      }
    }
    return espera;
  }

  fallo(usuario: string, ip: string) {
    for (const llave of this.llaves(usuario, ip)) {
      const r = this.vigente(llave);
      if (r) r.fallos++;
      else this.registros.set(llave, { fallos: 1, desde: this.ahora() });
    }
    this.limpiar();
  }

  exito(usuario: string, ip: string) {
    for (const llave of this.llaves(usuario, ip)) this.registros.delete(llave);
  }

  /** Evita que el mapa crezca sin fin con intentos viejos. */
  private limpiar() {
    if (this.registros.size < 5000) return;
    for (const llave of [...this.registros.keys()]) this.vigente(llave);
  }
}
