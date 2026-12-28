'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const QRCode = require('qrcode');
const { Client, LocalAuth } = require('whatsapp-web.js');

const PORT = parseInt(process.env.PORT || '3001', 10);
const SERVICE_TOKEN = process.env.WHATSAPP_SERVICE_TOKEN || 'monitor_wa_internal_secret_2026';
const AUTH_PATH = process.env.WWEBJS_AUTH_PATH || path.join(__dirname, '.wwebjs_auth');
const CACHE_PATH = process.env.WWEBJS_CACHE_PATH || path.join(__dirname, '.wwebjs_cache');
const CLIENT_ID = process.env.WWEBJS_CLIENT_ID || 'monitor-servicios';

const startedAt = Date.now();

let client = null;
let isInitializing = false;
let isManualLogout = false;
let reconnectTimer = null;

const statusState = {
  state: 'initializing', // initializing | qr | authenticated | ready | disconnected | auth_failure
  qrDataUrl: null,
  qrUpdatedAt: null,
  loadingPercent: 0,
  loadingMessage: null,
  info: null,
  lastError: null,
  reconnectAttempts: 0,
  lastStateChange: new Date().toISOString(),
};

function updateState(patch) {
  Object.assign(statusState, patch, {
    lastStateChange: new Date().toISOString(),
  });
}

/**
 * Detecta la ruta del ejecutable de Chromium disponible en el contenedor/sistema
 */
function resolveChromiumPath() {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

/**
 * Elimina locks huérfanos de Chromium (SingletonLock/Cookie/Socket) tras reinicios abruptos
 */
function cleanupChromiumLocks(dir) {
  if (!fs.existsSync(dir)) return;
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (
        entry.name === 'SingletonLock' ||
        entry.name === 'SingletonCookie' ||
        entry.name === 'SingletonSocket'
      ) {
        try {
          fs.rmSync(fullPath, { force: true });
          console.log(`[WA] Lock huérfano eliminado: ${fullPath}`);
        } catch (e) {
          console.warn(`[WA] No se pudo eliminar lock ${fullPath}:`, e.message);
        }
      } else if (entry.isDirectory()) {
        cleanupChromiumLocks(fullPath);
      }
    }
  } catch (err) {
    console.warn('[WA] Error inspeccionando locks de Chromium:', err.message);
  }
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function scheduleReconnect(reason) {
  clearReconnectTimer();
  const attempt = statusState.reconnectAttempts + 1;
  const delayMs = Math.min(30000, 5000 * attempt);
  updateState({
    reconnectAttempts: attempt,
    lastError: reason || statusState.lastError,
  });
  console.log(`[WA] Reintento automático #${attempt} programado en ${delayMs / 1000}s...`);
  reconnectTimer = setTimeout(() => {
    initializeClient();
  }, delayMs);
}

async function destroyClientSafe() {
  if (!client) return;
  const current = client;
  client = null;
  try {
    await current.destroy();
  } catch (err) {
    console.warn('[WA] Advertencia al destruir cliente:', err.message);
  }
}

async function initializeClient() {
  if (isInitializing) return;
  isInitializing = true;
  isManualLogout = false;
  clearReconnectTimer();

  try {
    await destroyClientSafe();
    cleanupChromiumLocks(AUTH_PATH);

    updateState({
      state: 'initializing',
      qrDataUrl: null,
      qrUpdatedAt: null,
      loadingPercent: 0,
      loadingMessage: 'Iniciando navegador Chromium...',
      info: null,
    });

    const executablePath = resolveChromiumPath();
    console.log(
      `[WA] Inicializando whatsapp-web.js (clientId=${CLIENT_ID}, chromium=${executablePath || 'default'})`
    );

    client = new Client({
      authStrategy: new LocalAuth({
        clientId: CLIENT_ID,
        dataPath: AUTH_PATH,
      }),
      webVersionCache: {
        type: 'local',
        path: CACHE_PATH,
      },
      puppeteer: {
        headless: true,
        executablePath,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-accelerated-2d-canvas',
          '--no-first-run',
          '--no-zygote',
          '--disable-gpu',
          '--disable-extensions',
        ],
      },
    });

    client.on('qr', async (qr) => {
      try {
        const qrDataUrl = await QRCode.toDataURL(qr, {
          width: 320,
          margin: 2,
          color: {
            dark: '#0f172a',
            light: '#ffffff',
          },
        });
        updateState({
          state: 'qr',
          qrDataUrl,
          qrUpdatedAt: new Date().toISOString(),
          loadingPercent: 0,
          loadingMessage: null,
          lastError: null,
        });
        console.log('[WA] Nuevo código QR generado y listo para escaneo.');
      } catch (err) {
        console.error('[WA] Error generando imagen QR:', err.message);
        updateState({ lastError: `Error generando QR: ${err.message}` });
      }
    });

    client.on('loading_screen', (percent, message) => {
      updateState({
        loadingPercent: Number(percent) || 0,
        loadingMessage: message || 'Cargando sesión de WhatsApp...',
      });
      console.log(`[WA] Cargando WhatsApp Web: ${percent}% - ${message}`);
    });

    client.on('authenticated', () => {
      console.log('[WA] Sesión autenticada correctamente.');
      updateState({
        state: 'authenticated',
        qrDataUrl: null,
        qrUpdatedAt: null,
        lastError: null,
        loadingMessage: 'Autenticado. Sincronizando chats...',
      });
    });

    client.on('auth_failure', (msg) => {
      console.error('[WA] Fallo de autenticación:', msg);
      updateState({
        state: 'auth_failure',
        qrDataUrl: null,
        qrUpdatedAt: null,
        info: null,
        lastError: msg || 'Error de autenticación en WhatsApp Web',
      });
      scheduleReconnect('Fallo de autenticación');
    });

    client.on('ready', () => {
      const wid = client?.info?.wid?._serialized || null;
      const phone = client?.info?.wid?.user || null;
      const pushname = client?.info?.pushname || 'Cuenta Vinculada';
      const platform = client?.info?.platform || 'WhatsApp';

      console.log(`[WA] Cliente LISTO: ${pushname} (${phone})`);
      updateState({
        state: 'ready',
        qrDataUrl: null,
        qrUpdatedAt: null,
        loadingPercent: 100,
        loadingMessage: null,
        lastError: null,
        reconnectAttempts: 0,
        info: {
          pushname,
          wid,
          phone,
          platform,
        },
      });
    });

    client.on('disconnected', (reason) => {
      console.warn('[WA] Cliente desconectado. Motivo:', reason);
      updateState({
        state: 'disconnected',
        qrDataUrl: null,
        qrUpdatedAt: null,
        info: null,
        lastError: isManualLogout ? null : `Desconectado: ${reason || 'pérdida de conexión'}`,
      });

      if (!isManualLogout) {
        scheduleReconnect(`Desconexión detectada (${reason || 'red'})`);
      }
    });

    await client.initialize();
  } catch (err) {
    console.error('[WA] Error durante initialize():', err.message);
    updateState({
      state: 'disconnected',
      qrDataUrl: null,
      info: null,
      lastError: err.message || 'No se pudo inicializar el motor de WhatsApp',
    });
    scheduleReconnect(err.message);
  } finally {
    isInitializing = false;
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Payload demasiado grande'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON inválido en el cuerpo de la petición'));
      }
    });
    req.on('error', reject);
  });
}

function isAuthorized(req) {
  const provided = req.headers['x-whatsapp-token'];
  return typeof provided === 'string' && provided === SERVICE_TOKEN;
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = urlObj.pathname;
  const method = req.method || 'GET';

  // Endpoint de salud para Docker healthcheck (no expone datos sensibles ni QR)
  if (method === 'GET' && pathname === '/health') {
    return sendJson(res, 200, {
      ok: true,
      state: statusState.state,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    });
  }

  // Verificar token interno en el resto de endpoints
  if (!isAuthorized(req)) {
    return sendJson(res, 401, {
      success: false,
      error: 'Token de servicio interno inválido o ausente',
    });
  }

  try {
    // GET /status
    if (method === 'GET' && pathname === '/status') {
      return sendJson(res, 200, {
        success: true,
        ...statusState,
        uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      });
    }

    // POST /restart
    if (method === 'POST' && pathname === '/restart') {
      console.log('[WA] Reinicio solicitado manualmente.');
      clearReconnectTimer();
      updateState({ reconnectAttempts: 0, lastError: null });
      initializeClient();
      return sendJson(res, 200, {
        success: true,
        message: 'Reiniciando motor de WhatsApp...',
      });
    }

    // POST /logout
    if (method === 'POST' && pathname === '/logout') {
      console.log('[WA] Cierre de sesión y desvinculación solicitado.');
      isManualLogout = true;
      clearReconnectTimer();

      if (client) {
        try {
          if (statusState.state === 'ready' || statusState.state === 'authenticated') {
            await client.logout();
          }
        } catch (err) {
          console.warn('[WA] Advertencia en client.logout():', err.message);
        }
        await destroyClientSafe();
      }

      // Eliminar credenciales persistidas de LocalAuth para generar un nuevo QR limpio
      const sessionFolder = path.join(AUTH_PATH, `session-${CLIENT_ID}`);
      if (fs.existsSync(sessionFolder)) {
        fs.rmSync(sessionFolder, { recursive: true, force: true });
        console.log(`[WA] Sesión persistida eliminada: ${sessionFolder}`);
      }

      updateState({
        state: 'disconnected',
        qrDataUrl: null,
        qrUpdatedAt: null,
        info: null,
        lastError: null,
        reconnectAttempts: 0,
      });

      // Reinicializar en segundo plano para mostrar nuevo QR inmediatamente
      setTimeout(() => {
        initializeClient();
      }, 800);

      return sendJson(res, 200, {
        success: true,
        message: 'Sesión de WhatsApp cerrada y desvinculada correctamente.',
      });
    }

    // GET /chats (grupos disponibles)
    if (method === 'GET' && pathname === '/chats') {
      if (statusState.state !== 'ready' || !client) {
        return sendJson(res, 409, {
          success: false,
          error: 'La sesión de WhatsApp no está conectada.',
        });
      }

      const chats = await client.getChats();
      const groups = chats
        .filter((c) => c.isGroup)
        .map((g) => ({
          id: g.id?._serialized || '',
          name: g.name || 'Grupo sin nombre',
          participantsCount: Array.isArray(g.participants) ? g.participants.length : 0,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      return sendJson(res, 200, {
        success: true,
        groups,
      });
    }

    // POST /send-test (HU-WA-03: Healthcheck del canal WhatsApp)
    if (method === 'POST' && pathname === '/send-test') {
      const startedCheckAt = Date.now();

      if (statusState.state !== 'ready' || !client) {
        return sendJson(res, 409, {
          success: false,
          code: 'NOT_CONNECTED',
          error: 'WhatsApp no está conectado. Escanea primero el código QR.',
        });
      }

      const body = await readJsonBody(req);
      const rawTo = String(body.to || '').trim();
      const customMessage = String(body.message || '').trim();

      if (!rawTo) {
        return sendJson(res, 400, {
          success: false,
          code: 'INVALID_FORMAT',
          error: 'Debes indicar un número de teléfono (con código de país) o un grupo destino.',
        });
      }

      let targetChatId = '';
      let targetLabel = rawTo;

      if (rawTo.endsWith('@g.us')) {
        // Verificar que el grupo exista y siga accesible
        try {
          const groupChat = await client.getChatById(rawTo);
          if (!groupChat || !groupChat.isGroup) {
            return sendJson(res, 400, {
              success: false,
              code: 'GROUP_NOT_FOUND',
              error: 'El grupo de WhatsApp seleccionado no existe o ya no está disponible.',
            });
          }
          targetChatId = groupChat.id?._serialized || rawTo;
          targetLabel = groupChat.name || rawTo;
        } catch (groupErr) {
          console.warn(`[WA] Grupo inválido (${rawTo}):`, groupErr.message);
          return sendJson(res, 400, {
            success: false,
            code: 'GROUP_NOT_FOUND',
            error: 'No se pudo encontrar el grupo seleccionado en esta cuenta de WhatsApp.',
          });
        }
      } else {
        // Normalizar número individual
        const digits = rawTo.replace(/\D/g, '');
        if (digits.length < 8 || digits.length > 15) {
          return sendJson(res, 400, {
            success: false,
            code: 'INVALID_FORMAT',
            error:
              'Formato de número inválido. Incluye el código de país sin signos (ej. 59170000000).',
          });
        }

        // Validar explícitamente con client.isRegisteredUser() y resolver ID oficial sin bloquear el proceso
        try {
          const numberId = await client.getNumberId(digits);
          const candidateId = numberId?._serialized || `${digits}@c.us`;
          const isRegistered = await client.isRegisteredUser(candidateId);

          if (!isRegistered || !numberId?._serialized) {
            console.log(`[WA] Número no registrado en WhatsApp: +${digits}`);
            return sendJson(res, 400, {
              success: false,
              code: 'NOT_REGISTERED',
              error: `El número +${digits} no tiene una cuenta de WhatsApp registrada.`,
            });
          }

          targetChatId = numberId._serialized;
          targetLabel = `+${digits}`;
        } catch (lookupErr) {
          console.warn(`[WA] Error validando usuario +${digits}:`, lookupErr.message);
          return sendJson(res, 400, {
            success: false,
            code: 'NOT_REGISTERED',
            error: `No se pudo verificar el número +${digits} en WhatsApp. Confirma el código de país.`,
          });
        }
      }

      const now = new Date();
      const nowFormatted = now.toLocaleString('es-BO', {
        timeZone: process.env.TZ || 'America/La_Paz',
        dateStyle: 'short',
        timeStyle: 'medium',
      });

      const serverHost = process.env.HOSTNAME || 'monitor-servicios';
      const headerLine = '[Monitor de Servicios] Prueba de conectividad (Healthcheck)';
      const bodyLines = customMessage
        ? [
            headerLine,
            `Nota: ${customMessage}`,
            `Estado del canal: Operativo`,
            `Fecha y hora del servidor: ${nowFormatted}`,
          ]
        : [
            headerLine,
            `Canal WhatsApp operativo y listo para enviar alertas.`,
            `Instancia: ${serverHost}`,
            `Fecha y hora del servidor: ${nowFormatted}`,
          ];

      const finalText = bodyLines.join('\n');

      try {
        const sent = await client.sendMessage(targetChatId, finalText);
        const latencyMs = Date.now() - startedCheckAt;

        console.log(
          `[WA] Healthcheck enviado a ${targetLabel} (${targetChatId}) en ${latencyMs}ms (id=${sent?.id?._serialized || 'ok'})`
        );

        return sendJson(res, 200, {
          success: true,
          messageId: sent?.id?._serialized || null,
          to: targetChatId,
          targetLabel,
          serverTime: nowFormatted,
          timestamp: now.toISOString(),
          latencyMs,
          message: `Mensaje de prueba entregado a ${targetLabel}.`,
        });
      } catch (sendErr) {
        console.error(`[WA] Error enviando prueba a ${targetChatId}:`, sendErr.message);
        return sendJson(res, 502, {
          success: false,
          code: 'SEND_FAILED',
          error: `No se pudo enviar el mensaje de prueba: ${sendErr.message || 'error desconocido'}`,
        });
      }
    }

    return sendJson(res, 404, { success: false, error: 'Ruta no encontrada' });
  } catch (err) {
    console.error(`[WA] Error en ${method} ${pathname}:`, err);
    return sendJson(res, 500, {
      success: false,
      error: err.message || 'Error interno en el servicio de WhatsApp',
    });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('========================================================');
  console.log(`SERVICIO WHATSAPP-WEB.JS ESCUCHANDO EN PUERTO ${PORT}`);
  console.log(`Persistencia LocalAuth: ${AUTH_PATH}`);
  console.log('========================================================');
  initializeClient();
});

async function gracefulShutdown(signal) {
  console.log(`[WA] Recibida señal ${signal}. Cerrando limpiamente...`);
  isManualLogout = true;
  clearReconnectTimer();
  await destroyClientSafe();
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
