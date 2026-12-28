import { NextResponse } from 'next/server';
import {
  callWhatsappService,
  requireAdminSession,
  WhatsappStatusResponse,
} from '@/lib/whatsapp';

export async function GET() {
  const { errorResponse } = await requireAdminSession();
  if (errorResponse) return errorResponse;

  try {
    const { status, data } = await callWhatsappService<WhatsappStatusResponse>('/status', {
      method: 'GET',
      timeoutMs: 8000,
    });

    return NextResponse.json(data, { status });
  } catch (error: unknown) {
    const message =
      error instanceof Error && error.name === 'AbortError'
        ? 'Tiempo de espera agotado al contactar el servicio de WhatsApp.'
        : 'El contenedor whatsapp-service no está disponible o aún está iniciando.';

    return NextResponse.json(
      {
        success: true,
        state: 'unreachable',
        qrDataUrl: null,
        qrUpdatedAt: null,
        loadingPercent: 0,
        loadingMessage: null,
        info: null,
        lastError: message,
        reconnectAttempts: 0,
        uptimeSeconds: 0,
      },
      { status: 200 }
    );
  }
}
