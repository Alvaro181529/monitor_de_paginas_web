import { NextResponse } from 'next/server';
import { callWhatsappService, requireAdminSession } from '@/lib/whatsapp';

export async function GET() {
  const { errorResponse } = await requireAdminSession();
  if (errorResponse) return errorResponse;

  try {
    const { status, data } = await callWhatsappService('/chats', {
      method: 'GET',
      timeoutMs: 15000,
    });

    return NextResponse.json(data, { status });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        success: false,
        groups: [],
        error:
          (error as Error).message || 'No se pudieron obtener los grupos de WhatsApp.',
      },
      { status: 502 }
    );
  }
}
