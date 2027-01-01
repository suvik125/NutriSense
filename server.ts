import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

import scanHandler from './api/scan.js';
import chatHandler from './api/chat.js';
import fitjourneyAutomationHandler from './api/fitjourney-automation.js';
import mcpHandler from './api/mcp.js';
import sttHandler from './api/stt.js';
import ttsHandler from './api/tts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  const wrapHandler =
    (handler: (req: express.Request, res: express.Response) => Promise<unknown> | unknown) =>
    async (req: express.Request, res: express.Response) => {
      try {
        await handler(req, res);
      } catch (err) {
        if (!res.headersSent) {
          const message = err instanceof Error ? err.message : 'Internal server error';
          res.status(500).json({ error: message });
        }
      }
    };

  // Mount NutriSense API endpoints
  app.all('/api/scan', wrapHandler(scanHandler));
  app.all('/api/chat', wrapHandler(chatHandler));
  app.all('/api/fitjourney-automation', wrapHandler(fitjourneyAutomationHandler));
  app.all('/api/mcp', wrapHandler(mcpHandler));
  app.all('/api/stt', wrapHandler(sttHandler));
  app.all('/api/tts', wrapHandler(ttsHandler));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NutriSense server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NutriSense server:', err);
  process.exit(1);
});
