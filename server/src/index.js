import 'dotenv/config';
import http from 'http';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import mongoose from 'mongoose';
import { initRealtime } from './realtime/index.js';
import { startClock } from './services/clock.service.js';

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL, credentials: true }));
app.use(express.json());

app.get('/api/v1/health', (req, res) => res.json({ success: true, data: { status: 'ok' } }));

// Central error handler: consistent JSON shape, no stack traces
app.use((err, req, res, next) => {
  const status = err.status || 500;
  res.status(status).json({
    success: false,
    error: {
      code: err.code || 'SERVER_ERROR',
      message: status === 500 ? 'Something went wrong' : err.message,
    },
  });
});

const server = http.createServer(app);
initRealtime(server);

const PORT = process.env.PORT || 5000;
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => startClock())
  .then(() => server.listen(PORT, () => console.log(`Server on :${PORT}`)))
  .catch((e) => {
    console.error('Mongo connection failed', e.message);
    process.exit(1);
  });
