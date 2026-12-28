'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  MessageSquare,
  QrCode,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Send,
  LogOut,
  Smartphone,
  ShieldAlert,
  Loader2,
  Wifi,
  WifiOff,
  Phone,
  Users,
  Clock,
} from 'lucide-react';
import { toast } from 'sonner';

interface WhatsappDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentUserRole?: string;
}

type WhatsappState =
  | 'initializing'
  | 'qr'
  | 'authenticated'
  | 'ready'
  | 'disconnected'
  | 'auth_failure'
  | 'unreachable';

interface WhatsappStatus {
  state: WhatsappState;
  qrDataUrl: string | null;
  qrUpdatedAt: string | null;
  loadingPercent: number;
  loadingMessage: string | null;
  info: {
    pushname: string;
    wid: string | null;
    phone: string | null;
    platform: string;
  } | null;
  lastError: string | null;
  reconnectAttempts: number;
  uptimeSeconds: number;
}

interface WhatsappGroup {
  id: string;
  name: string;
  participantsCount: number;
}

export function WhatsappDialog({
  open,
  onOpenChange,
  currentUserRole,
}: WhatsappDialogProps) {
  const [status, setStatus] = useState<WhatsappStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  // Estado para prueba de envío (HU-WA-03)
  const [targetMode, setTargetMode] = useState<'phone' | 'group'>('phone');
  const [testPhone, setTestPhone] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [groups, setGroups] = useState<WhatsappGroup[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [testMessage, setTestMessage] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [lastTestResult, setLastTestResult] = useState<{
    success: boolean;
    text: string;
    timestamp: string;
    serverTime?: string;
    latencyMs?: number;
    code?: string;
  } | null>(null);

  const isAdmin = currentUserRole === 'admin';

  const fetchStatus = useCallback(
    async (silent = false) => {
      if (!open || !isAdmin) return;
      if (!silent) setLoading(true);
      try {
        const res = await fetch('/api/whatsapp/status', { cache: 'no-store' });
        const data = await res.json();
        if (res.status === 403 || res.status === 401) {
          toast.error(data.error || 'No autorizado');
          onOpenChange(false);
          return;
        }
        if (data.success) {
          setStatus({
            state: data.state || 'disconnected',
            qrDataUrl: data.qrDataUrl || null,
            qrUpdatedAt: data.qrUpdatedAt || null,
            loadingPercent: data.loadingPercent || 0,
            loadingMessage: data.loadingMessage || null,
            info: data.info || null,
            lastError: data.lastError || null,
            reconnectAttempts: data.reconnectAttempts || 0,
            uptimeSeconds: data.uptimeSeconds || 0,
          });
        }
      } catch (err: unknown) {
        if (!silent) {
          toast.error(`Error consultando WhatsApp: ${(err as Error).message}`);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [open, isAdmin, onOpenChange]
  );

  const fetchGroups = useCallback(async () => {
    setLoadingGroups(true);
    try {
      const res = await fetch('/api/whatsapp/chats', { cache: 'no-store' });
      const data = await res.json();
      if (data.success && Array.isArray(data.groups)) {
        setGroups(data.groups);
      } else if (data.error) {
        toast.error(data.error);
      }
    } catch (err: unknown) {
      toast.error(`No se pudieron cargar los grupos: ${(err as Error).message}`);
    } finally {
      setLoadingGroups(false);
    }
  }, []);

  // Carga inicial al abrir el modal
  useEffect(() => {
    if (open && isAdmin) {
      setLastTestResult(null);
      fetchStatus(false);
    }
  }, [open, isAdmin, fetchStatus]);

  // Auto-polling mientras el modal esté abierto para actualizar QR y conexión en vivo
  useEffect(() => {
    if (!open || !isAdmin) return;
    const isTransient =
      !status ||
      status.state === 'initializing' ||
      status.state === 'qr' ||
      status.state === 'authenticated';
    const intervalMs = isTransient ? 3000 : 10000;

    const timer = setInterval(() => {
      fetchStatus(true);
    }, intervalMs);

    return () => clearInterval(timer);
  }, [open, isAdmin, status, fetchStatus]);

  // Cargar grupos automáticamente cuando cambia a pestaña de grupo y está conectado
  useEffect(() => {
    if (open && status?.state === 'ready' && targetMode === 'group' && groups.length === 0) {
      fetchGroups();
    }
  }, [open, status?.state, targetMode, groups.length, fetchGroups]);

  const handleRestart = async () => {
    setActionLoading(true);
    try {
      const res = await fetch('/api/whatsapp/restart', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'No se pudo reiniciar el motor');
      }
      toast.success('Reiniciando motor de WhatsApp...');
      setTimeout(() => fetchStatus(true), 1200);
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleLogout = async () => {
    if (
      !confirm(
        '¿Deseas cerrar la sesión y desvincular esta cuenta de WhatsApp? Deberás escanear un nuevo código QR para volver a conectar.'
      )
    ) {
      return;
    }

    setActionLoading(true);
    try {
      const res = await fetch('/api/whatsapp/logout', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'No se pudo desvincular la cuenta');
      }
      toast.success('Cuenta de WhatsApp desvinculada correctamente');
      setGroups([]);
      setSelectedGroupId('');
      setLastTestResult(null);
      setTimeout(() => fetchStatus(true), 1200);
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = targetMode === 'group' ? selectedGroupId : testPhone.trim();

    if (!target) {
      toast.error(
        targetMode === 'group'
          ? 'Selecciona un grupo de destino'
          : 'Ingresa un número con código de país (ej. 59170000000)'
      );
      return;
    }

    setSendingTest(true);
    setLastTestResult(null);
    try {
      const res = await fetch('/api/whatsapp/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: target,
          message: testMessage.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        const errMsg = data.error || 'Error al enviar el mensaje de prueba';
        setLastTestResult({
          success: false,
          text: errMsg,
          timestamp: new Date().toLocaleTimeString(),
          code: data.code,
        });
        toast.error(errMsg);
        return;
      }

      const okMsg =
        data.message ||
        `Mensaje de prueba enviado a ${targetMode === 'group' ? 'grupo seleccionado' : target}`;
      setLastTestResult({
        success: true,
        text: okMsg,
        timestamp: new Date().toLocaleTimeString(),
        serverTime: data.serverTime,
        latencyMs: data.latencyMs,
      });
      toast.success(okMsg);
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Fallo de red al enviar prueba';
      setLastTestResult({
        success: false,
        text: msg,
        timestamp: new Date().toLocaleTimeString(),
      });
      toast.error(msg);
    } finally {
      setSendingTest(false);
    }
  };

  const formatUptime = (seconds: number) => {
    if (!seconds || seconds < 60) return `${seconds || 0}s`;
    const mins = Math.floor(seconds / 60);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${remMins}m`;
  };

  const renderStateBadge = () => {
    const state = status?.state || 'initializing';
    switch (state) {
      case 'ready':
        return (
          <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[10px] sm:text-xs flex items-center gap-1">
            <Wifi className="w-3 h-3" /> Conectado
          </Badge>
        );
      case 'qr':
        return (
          <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 text-[10px] sm:text-xs flex items-center gap-1">
            <QrCode className="w-3 h-3" /> Esperando QR
          </Badge>
        );
      case 'authenticated':
      case 'initializing':
        return (
          <Badge className="bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30 text-[10px] sm:text-xs flex items-center gap-1">
            <Loader2 className="w-3 h-3 animate-spin" />
            {state === 'authenticated' ? 'Sincronizando' : 'Iniciando'}
          </Badge>
        );
      default:
        return (
          <Badge className="bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30 text-[10px] sm:text-xs flex items-center gap-1">
            <WifiOff className="w-3 h-3" /> Desconectado
          </Badge>
        );
    }
  };

  if (!isAdmin) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-0.75rem)] sm:w-[94vw] max-w-xl p-3 sm:p-5 max-h-[94vh] overflow-y-auto">
        <DialogHeader className="pr-8 pb-2 border-b border-border/40">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-sm sm:text-base font-bold truncate">
                  Integración WhatsApp Web
                </DialogTitle>
                <DialogDescription className="text-[10px] sm:text-xs truncate">
                  Vinculación persistente (whatsapp-web.js) y prueba del canal.
                </DialogDescription>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {renderStateBadge()}
              <Button
                variant="outline"
                size="icon"
                onClick={() => fetchStatus(false)}
                disabled={loading}
                className="h-7 w-7"
                title="Actualizar estado"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </Button>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-3.5 pt-1">
          {/* ESTADO: CARGANDO INICIAL */}
          {loading && !status ? (
            <div className="py-10 text-center space-y-2">
              <Loader2 className="w-6 h-6 animate-spin text-primary mx-auto" />
              <p className="text-xs text-muted-foreground">
                Consultando estado del servicio de WhatsApp...
              </p>
            </div>
          ) : status?.state === 'ready' && status.info ? (
            /* ESTADO: CONECTADO */
            <>
              <div className="p-3 sm:p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-foreground truncate">
                        {status.info.pushname}
                      </div>
                      <div className="text-[11px] text-muted-foreground font-mono flex items-center gap-1.5 flex-wrap">
                        <span>+{status.info.phone || 'N/D'}</span>
                        <span>&bull;</span>
                        <span>{status.info.platform}</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-[10px] text-muted-foreground flex items-center gap-1 bg-background/70 px-2 py-1 rounded-md border">
                    <Clock className="w-3 h-3 text-emerald-500" />
                    <span>Activo: {formatUptime(status.uptimeSeconds)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-emerald-500/20 flex-wrap">
                  <span className="text-[10px] sm:text-[11px] text-emerald-700 dark:text-emerald-300">
                    Sesión persistente activa en volumen Docker.
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleLogout}
                    disabled={actionLoading}
                    className="h-7 text-[11px] text-destructive border-destructive/30 hover:bg-destructive/10 flex items-center gap-1"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>{actionLoading ? 'Cerrando...' : 'Desvincular'}</span>
                  </Button>
                </div>
              </div>

              {/* SECCIÓN DE PRUEBA DE ENVÍO (HU-WA-03) */}
              <form
                onSubmit={handleSendTest}
                className="p-3 sm:p-4 rounded-xl border border-border/80 bg-card space-y-3"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h4 className="text-xs sm:text-sm font-semibold flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5 text-primary" />
                      Mensaje de Prueba (Healthcheck)
                    </h4>
                    <p className="text-[10px] sm:text-[11px] text-muted-foreground">
                      Verifica la entrega hacia un número o grupo antes de activar alertas.
                    </p>
                  </div>

                  <div className="flex items-center gap-1 p-0.5 bg-muted rounded-lg border text-[10px]">
                    <button
                      type="button"
                      onClick={() => setTargetMode('phone')}
                      className={`px-2 py-1 rounded-md flex items-center gap-1 transition-colors ${
                        targetMode === 'phone'
                          ? 'bg-background text-foreground font-semibold shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Phone className="w-3 h-3" /> Número
                    </button>
                    <button
                      type="button"
                      onClick={() => setTargetMode('group')}
                      className={`px-2 py-1 rounded-md flex items-center gap-1 transition-colors ${
                        targetMode === 'group'
                          ? 'bg-background text-foreground font-semibold shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Users className="w-3 h-3" /> Grupo
                    </button>
                  </div>
                </div>

                {targetMode === 'phone' ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[10px] sm:text-xs font-semibold text-foreground">
                        Número con código de país <span className="text-red-500">*</span>
                      </label>
                      {status.info.phone && (
                        <button
                          type="button"
                          onClick={() => setTestPhone(status.info?.phone || '')}
                          className="text-[10px] text-primary hover:underline font-medium"
                        >
                          Usar mi número (+{status.info.phone})
                        </button>
                      )}
                    </div>
                    <Input
                      type="text"
                      placeholder="Ej. 59170000000"
                      value={testPhone}
                      onChange={(e) => setTestPhone(e.target.value)}
                      className="h-8 text-xs font-mono"
                    />
                    <p className="text-[9px] sm:text-[10px] text-muted-foreground">
                      Se valida con WhatsApp antes de enviar; el mensaje incluye fecha y hora del servidor.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] sm:text-xs font-semibold text-foreground">
                        Seleccionar Grupo <span className="text-red-500">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={fetchGroups}
                        disabled={loadingGroups}
                        className="text-[10px] text-primary hover:underline flex items-center gap-1"
                      >
                        <RefreshCw className={`w-2.5 h-2.5 ${loadingGroups ? 'animate-spin' : ''}`} />
                        Actualizar grupos
                      </button>
                    </div>
                    <select
                      value={selectedGroupId}
                      onChange={(e) => setSelectedGroupId(e.target.value)}
                      className="w-full h-8 px-2 rounded-md border border-input bg-background text-xs outline-none focus:border-ring"
                    >
                      <option value="">
                        {loadingGroups
                          ? 'Cargando grupos...'
                          : groups.length === 0
                          ? 'No se encontraron grupos disponibles'
                          : 'Selecciona un grupo de WhatsApp...'}
                      </option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.participantsCount} miembros)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-[10px] sm:text-xs font-semibold text-foreground">
                    Mensaje personalizado (opcional)
                  </label>
                  <Input
                    type="text"
                    placeholder="Dejar vacío para enviar mensaje de verificación estándar"
                    value={testMessage}
                    onChange={(e) => setTestMessage(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>

                {lastTestResult && (
                  <div
                    className={`p-2.5 rounded-lg text-[11px] flex items-start gap-2 border ${
                      lastTestResult.success
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                        : 'bg-destructive/10 text-destructive border-destructive/30'
                    }`}
                  >
                    {lastTestResult.success ? (
                      <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <span className="font-semibold block">{lastTestResult.text}</span>
                      <div className="text-[10px] opacity-85 flex items-center gap-2 flex-wrap">
                        <span>
                          Servidor: {lastTestResult.serverTime || lastTestResult.timestamp}
                        </span>
                        {typeof lastTestResult.latencyMs === 'number' && (
                          <span className="font-mono">&bull; {lastTestResult.latencyMs}ms</span>
                        )}
                        {!lastTestResult.success && lastTestResult.code === 'NOT_REGISTERED' && (
                          <span className="font-medium">
                            &bull; Cuenta no registrada en WhatsApp
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <Button
                  type="submit"
                  size="sm"
                  disabled={sendingTest}
                  className="w-full h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center gap-1.5"
                >
                  {sendingTest ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Validando y enviando prueba...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Enviar Prueba</span>
                    </>
                  )}
                </Button>
              </form>
            </>
          ) : status?.state === 'qr' && status.qrDataUrl ? (
            /* ESTADO: CÓDIGO QR LISTO PARA ESCANEO (HU-WA-02) */
            <div className="p-3 sm:p-4 rounded-xl border border-border/80 bg-muted/30 space-y-3 text-center">
              <div className="space-y-0.5">
                <h4 className="text-xs sm:text-sm font-bold text-foreground flex items-center justify-center gap-1.5">
                  <Smartphone className="w-4 h-4 text-emerald-500" />
                  Escanea el Código QR con WhatsApp
                </h4>
                <p className="text-[10px] sm:text-xs text-muted-foreground">
                  El estado cambiará automáticamente a Conectado al confirmar en tu teléfono.
                </p>
              </div>

              <div className="inline-block p-2.5 bg-white rounded-xl shadow-sm border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={status.qrDataUrl}
                  alt="Código QR de WhatsApp Web"
                  className="w-48 h-48 sm:w-56 sm:h-56 object-contain mx-auto"
                />
              </div>

              <ol className="text-left text-[10px] sm:text-xs text-muted-foreground space-y-1 max-w-sm mx-auto bg-background p-2.5 rounded-lg border">
                <li>1. Abre WhatsApp en el teléfono que enviará las alertas.</li>
                <li>2. Ve a <strong>Dispositivos vinculados</strong> y pulsa <strong>Vincular un dispositivo</strong>.</li>
                <li>3. Apunta la cámara hacia este código QR.</li>
              </ol>

              <div className="flex items-center justify-between gap-2 pt-1 text-[10px] text-muted-foreground flex-wrap">
                <span>
                  Actualizado:{' '}
                  {status.qrUpdatedAt
                    ? new Date(status.qrUpdatedAt).toLocaleTimeString()
                    : 'Reciente'}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleRestart}
                  disabled={actionLoading}
                  className="h-7 text-[11px] flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${actionLoading ? 'animate-spin' : ''}`} />
                  <span>Regenerar QR</span>
                </Button>
              </div>
            </div>
          ) : status?.state === 'initializing' || status?.state === 'authenticated' ? (
            /* ESTADO: INICIALIZANDO / SINCRONIZANDO */
            <div className="p-5 sm:p-6 rounded-xl border border-border/80 bg-muted/20 text-center space-y-3">
              <Loader2 className="w-7 h-7 animate-spin text-primary mx-auto" />
              <div className="space-y-1">
                <h4 className="text-xs sm:text-sm font-semibold">
                  {status.state === 'authenticated'
                    ? 'Sesión autenticada, cargando chats...'
                    : 'Iniciando motor de WhatsApp Web...'}
                </h4>
                <p className="text-[11px] text-muted-foreground">
                  {status.loadingMessage ||
                    'Preparando Chromium headless y verificando sesión persistente...'}
                </p>
              </div>
              {status.loadingPercent > 0 && (
                <div className="max-w-xs mx-auto space-y-1">
                  <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${Math.min(100, status.loadingPercent)}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-muted-foreground font-mono">
                    {status.loadingPercent}%
                  </span>
                </div>
              )}
            </div>
          ) : (
            /* ESTADO: DESCONECTADO / ERROR / NO ALCANZABLE */
            <div className="p-4 rounded-xl border border-destructive/30 bg-destructive/5 space-y-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <h4 className="text-xs sm:text-sm font-semibold text-foreground">
                    {status?.state === 'unreachable'
                      ? 'Servicio de WhatsApp no disponible'
                      : 'Sesión de WhatsApp desconectada'}
                  </h4>
                  <p className="text-[11px] text-muted-foreground break-words">
                    {status?.lastError ||
                      'No se pudo establecer conexión con el contenedor whatsapp-service.'}
                  </p>
                  {status && status.reconnectAttempts > 0 && (
                    <p className="text-[10px] text-muted-foreground">
                      Reintentos automáticos ejecutados: {status.reconnectAttempts}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleRestart}
                  disabled={actionLoading}
                  className="h-7 text-xs flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${actionLoading ? 'animate-spin' : ''}`} />
                  <span>Reiniciar Motor</span>
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
