import { NextResponse } from 'next/server';
import { callWhatsappService, requireAdminSession } from '@/lib/whatsapp';

export async function POST(request: Request) {
  const { errorResponse } = await requireAdminSession();
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const to = typeof body.to === 'string' ? body.to.trim() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!to) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_FORMAT',
          error: 'Debes especificar un número de teléfono con código de país o un grupo destino.',
        },
        { status: 400 }
      );
    }

    if (!to.endsWith('@g.us')) {
      const digits = to.replace(/\D/g, '');
      if (digits.length < 8 || digits.length > 15) {
        return NextResponse.json(
          {
            success: false,
            code: 'INVALID_FORMAT',
            error:
              'Formato de número inválido. Ingresa el código de país y número sin signos (ej. 59170000000).',
          },
          { status: 400 }
        );
      }
    }

    if (message.length > 500) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_MESSAGE',
          error: 'El mensaje de prueba no puede superar los 500 caracteres.',
        },
        { status: 400 }
      );
    }

    const { status, data } = await callWhatsappService('/send-test', {
      method: 'POST',
      body: { to, message },
      timeoutMs: 25000,
    });

    return NextResponse.json(data, { status });
  } catch (error: unknown) {
    const isTimeout = error instanceof Error && error.name === 'AbortError';
    return NextResponse.json(
      {
        success: false,
        code: isTimeout ? 'TIMEOUT' : 'UNREACHABLE',
        error: isTimeout
          ? 'Tiempo de espera agotado al enviar el mensaje de prueba.'
          : (error as Error).message || 'No se pudo contactar con el servicio de WhatsApp.',
      },
      { status: 502 }
    );
  }
}
