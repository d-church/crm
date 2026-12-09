import { fileURLToPath, URL } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Мініап віддається тим самим сервером, що й CRM, але з префіксом `/tg`, тож і
 * всі посилання на ассети мають бути від нього. Без цього бандл шукав би себе в
 * корені домену й у телеграмі відкривалася б біла сторінка.
 */
const BASE = '/tg/';

export default defineConfig(() => {
  const apiTarget = process.env.API_TARGET ?? 'http://127.0.0.1:3000';
  const port = Number(process.env.MINIAPP_PORT ?? 3002);

  return {
    base: BASE,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    build: {
      // Застосунок відкривають з телефона, часто на поганому звʼязку, і кожен
      // зайвий запит коштує. Ліміт підказує, коли бандл почав рости.
      chunkSizeWarningLimit: 200,
    },
    server: {
      port,
      proxy: {
        '/api': { target: apiTarget, changeOrigin: true },
      },
    },
  };
});
