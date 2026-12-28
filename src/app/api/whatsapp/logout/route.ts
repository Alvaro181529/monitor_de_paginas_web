import { NextResponse } from 'next/server';
import { callWhatsappService, requireAdminSession } from '@/lib/whatsapp';

export async function POST() {
  const { errorResponse } = await requireAdminSession();
  if (errorResponse) return errorResponse;

  try {
    const { status, data } = await callWhatsappService('/logout', {
      method: 'POST',
      timeoutMs: 20000,
    });

    return NextResponse.json(data, { status });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        success: false,
        error:
          (error as Error).message || 'Error al cerrar la sesión de WhatsApp.',
      },
      { status: 502 }
    );
  }
}
