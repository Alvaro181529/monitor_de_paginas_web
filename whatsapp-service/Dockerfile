FROM node:20-alpine

WORKDIR /app

# Instalar Chromium y librerías del sistema requeridas por Puppeteer / whatsapp-web.js
RUN apk add --no-cache \
    chromium \
    nss \
    freetype \
    harfbuzz \
    ca-certificates \
    ttf-freefont \
    font-noto-emoji \
    curl

# Configurar Puppeteer para usar el Chromium del sistema sin descargar otro binario
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser
ENV NODE_ENV=production
ENV PORT=3001

COPY package.json ./
RUN npm install --omit=dev

COPY server.js ./

# Directorios para persistencia de sesión y caché
RUN mkdir -p /app/.wwebjs_auth /app/.wwebjs_cache

EXPOSE 3001

CMD ["node", "server.js"]
