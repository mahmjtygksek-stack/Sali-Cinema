import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, RefreshCw, ShieldCheck, Smartphone, Trash2, X } from "lucide-react";

type PairedDevice = {
  id: string;
  name: string;
  pairedAt: number;
  lastSeenAt: number;
};

type PairingStatus = {
  code: string;
  expiresAt: number;
  devices: PairedDevice[];
};

export const DevicePairingPanel: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const [status, setStatus] = useState<PairingStatus | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/pairing/status", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || "Eşleştirme kodu alınamadı.");
      setStatus(payload);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Eşleştirme kodu alınamadı.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadStatus();
    const timer = window.setInterval(loadStatus, 30_000);
    return () => window.clearInterval(timer);
  }, [loadStatus, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if (event.key === "Escape" || event.key === "Backspace") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose, open]);

  const rotateCode = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/pairing/rotate", { method: "POST" });
      const payload = await response.json();
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || "Yeni kod alınamadı.");
      setStatus((current) => ({
        code: payload.code,
        expiresAt: payload.expiresAt,
        devices: current?.devices || []
      }));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Yeni kod alınamadı.");
    } finally {
      setLoading(false);
    }
  };

  const removeDevice = async (deviceId: string) => {
    try {
      const response = await fetch(`/api/pairing/devices/${encodeURIComponent(deviceId)}`, { method: "DELETE" });
      const payload = await response.json();
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || "Cihaz kaldırılamadı.");
      setStatus((current) => current ? { ...current, devices: payload.devices || [] } : current);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Cihaz kaldırılamadı.");
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[1800] flex items-center justify-center bg-black/82 p-6 backdrop-blur-2xl"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <motion.section
            className="relative w-full max-w-2xl overflow-hidden rounded-[2rem] border border-emerald-300/18 bg-[#080d0c]/96 p-7 shadow-[0_35px_120px_rgba(0,0,0,0.82),0_0_70px_rgba(52,211,153,0.08)]"
            initial={{ y: 24, scale: 0.97, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 18, scale: 0.98, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_0%,rgba(52,211,153,0.12),transparent_38%)]" />
            <button
              type="button"
              onClick={onClose}
              className="absolute right-5 top-5 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/65 transition hover:bg-white/10 hover:text-white"
              aria-label="Kapat"
            >
              <X size={19} />
            </button>

            <div className="relative">
              <div className="flex items-center gap-3 text-emerald-300">
                <ShieldCheck size={22} />
                <span className="text-[11px] font-black uppercase tracking-[0.28em]">Güvenli cihaz bağlantısı</span>
              </div>
              <h2 className="mt-4 text-3xl font-black tracking-tight text-white">Telefonunu Sali Cinema’ya bağla</h2>
              <p className="mt-2 max-w-xl text-sm font-semibold leading-6 text-white/48">
                Telefonda Profil → Cihaz eşleştirme alanına bu altı haneli kodu gir. Liste, izlenenler ve kaldığın yer iki cihazda ortak kalır.
              </p>

              <div className="mt-7 flex items-center justify-between gap-5 rounded-3xl border border-emerald-300/16 bg-emerald-300/[0.055] px-6 py-5">
                <div>
                  <div className="text-[10px] font-black uppercase tracking-[0.25em] text-emerald-200/55">10 dakika geçerli kod</div>
                  <div className="mt-2 font-mono text-5xl font-black tracking-[0.22em] text-white tabular-nums">
                    {status?.code ? `${status.code.slice(0, 3)} ${status.code.slice(3)}` : "--- ---"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={rotateCode}
                  disabled={loading}
                  className="flex h-12 items-center gap-2 rounded-2xl border border-white/12 bg-white/[0.07] px-4 text-[11px] font-black uppercase tracking-[0.15em] text-white/74 transition hover:bg-white/12 disabled:opacity-40"
                >
                  <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
                  Yeni kod
                </button>
              </div>

              {error && (
                <div className="mt-4 rounded-2xl border border-rose-400/25 bg-rose-400/10 px-4 py-3 text-sm font-bold text-rose-100">
                  {error}
                </div>
              )}

              <div className="mt-7 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-black text-white/82">
                  <Smartphone size={18} className="text-emerald-300" />
                  Bağlı telefonlar
                </div>
                <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 font-mono text-[10px] font-black text-white/45">
                  {status?.devices.length || 0} CİHAZ
                </span>
              </div>

              <div className="mt-3 grid gap-2">
                {status?.devices.length ? status.devices.map((device) => (
                  <div key={device.id} className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.035] px-4 py-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-300/10 text-emerald-300">
                      <CheckCircle2 size={19} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-black text-white/86">{device.name}</div>
                      <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/30">Güvenli bağlantı etkin</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeDevice(device.id)}
                      className="flex h-9 w-9 items-center justify-center rounded-xl text-white/30 transition hover:bg-rose-400/10 hover:text-rose-200"
                      aria-label={`${device.name} cihazını kaldır`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                )) : (
                  <div className="rounded-2xl border border-dashed border-white/10 px-4 py-5 text-center text-sm font-semibold text-white/32">
                    Henüz eşleştirilmiş telefon yok.
                  </div>
                )}
              </div>
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
