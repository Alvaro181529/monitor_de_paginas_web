import { NextResponse } from 'next/server';
import { getSession, TokenPayload } from '@/lib/auth';

const WHATSAPP_SERVICE_URL =
  process.env.WHATSAPP_SERVICE_URL || 'http://whatsapp-service:3001';
const WHATSAPP_SERVICE_TOKEN =
  process.env.WHATSAPP_SERVICE_TOKEN || 'monitor_wa_internal_secret_2026';

export type WhatsappState =
  | 'initializing'
  | 'qr'
  | 'authenticated'
  | 'ready'
  | 'disconnected'
  | 'auth_failure'
  | 'unreachable';

export interface WhatsappAccountInfo {
  pushname: string;
  wid: string | null;
  phone: string | null;
  platform: string;
}

export interface WhatsappStatusResponse {
  success: boolean;
  state: WhatsappState;
  qrDataUrl: string | null;
  qrUpdatedAt: string | null;
  loadingPercent: number;
  loadingMessage: string | null;
  info: WhatsappAccountInfo | null;
  lastError: string | null;
  reconnectAttempts: number;
  uptimeSeconds: number;
  lastStateChange?: string;
}

/**
 * Valida que el usuario autenticado tenga rol de administrador.
 * Devuelve la sesión o una NextResponse de error (401/403).
 */
export async function requireAdminSession(): Promise<
  { session: TokenPayload; errorResponse: null } | { session: null; errorResponse: NextResponse }
> {
  const session = await getSession();
  if (!session) {
    return {
      session: null,
      errorResponse: NextResponse.json(
        { success: false, error: 'No autorizado. Se requiere iniciar sesión.' },
        { status: 401 }
      ),
    };
  }

  if (session.role !== 'admin') {
    return {
      session: null,
      errorResponse: NextResponse.json(
        {
          success: false,
          error: 'Acceso denegado. Solo administradores pueden gestionar la integración de WhatsApp.',
        },
        { status: 403 }
      ),
    };
  }

  return { session, errorResponse: null };
}

/**
 * Realiza una petición HTTP autenticada hacia el microservicio whatsapp-service
 */
export async function callWhatsappService<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    body?: Record<string, unknown>;
    timeoutMs?: number;
  } = {}
): Promise<{ status: number; data: T }> {
  const { method = 'GET', body, timeoutMs = 15000 } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${WHATSAPP_SERVICE_URL}${path}`, {
      method,
      headers: {
        'x-whatsapp-token': WHATSAPP_SERVICE_TOKEN,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: 'no-store',
    });

    const data = (await res.json()) as T;
    return { status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}
