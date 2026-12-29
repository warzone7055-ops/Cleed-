import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

import {
  ANIMATED_EMOJIS,
  ANTINUKE_RULES,
  ANTINUKE_TRIGGERS,
  BOT_META,
  CATEGORY_ADMIN_CMDS,
  CHANNEL_WORK_OPTIONS,
  HELP_CATEGORIES,
  QUARANTINE_RULES,
  ROLE_WORK_OPTIONS,
  RULEMAKER_ACTIONS,
  SPECIAL_ROLES,
  STICKER_WORK_OPTIONS,
  VC_ADMIN_CMDS,
} from './lib/botData.js';
import { generateBotFiles } from './lib/botGenerator.js';
import { encodeAnimatedEmojiGif } from './lib/gifEncoder.js';
import { ensurePwaIcons } from './lib/iconGenerator.js';
import { buildZip } from './lib/zipBuilder.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3000);

// Ensure PNG icons exist for Android Chrome & iOS Safari PWA installability
ensurePwaIcons(publicDir);

// Cache generated GIFs & ZIP buffer in memory for instant downloads
const gifCache = new Map();
let zipBufferCache = null;

function getEmojiGif(name) {
  if (!gifCache.has(name)) {
    gifCache.set(name, encodeAnimatedEmojiGif(name, { size: 128, frames: 8, delayCs: 10 }));
  }
  return gifCache.get(name);
}

function getZipBuffer() {
  if (!zipBufferCache) {
    const files = generateBotFiles();
    zipBufferCache = buildZip(files);
  }
  return zipBufferCache;
}

const app = express();
app.use(express.json());

// Basic health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, bot: BOT_META.name });
});

// Complete bot metadata, emojis, rules, commands, and file tree
app.get('/api/bot-data', (_req, res) => {
  const files = generateBotFiles().map((f) => ({
    path: f.path,
    lang: f.lang,
    size: Buffer.isBuffer(f.content) ? f.content.length : Buffer.byteLength(f.content, 'utf8'),
  }));
  const zipSize = getZipBuffer().length;
  res.json({
    meta: BOT_META,
    roles: SPECIAL_ROLES,
    antinukeTriggers: ANTINUKE_TRIGGERS,
    antinukeRules: ANTINUKE_RULES,
    quarantineRules: QUARANTINE_RULES,
    emojis: ANIMATED_EMOJIS,
    rulemakerActions: RULEMAKER_ACTIONS,
    channelWorkOptions: CHANNEL_WORK_OPTIONS,
    roleWorkOptions: ROLE_WORK_OPTIONS,
    stickerWorkOptions: STICKER_WORK_OPTIONS,
    categories: HELP_CATEGORIES,
    categoryAdminCmds: CATEGORY_ADMIN_CMDS,
    vcAdminCmds: VC_ADMIN_CMDS,
    files,
    zipSize,
  });
});

// Read single generated text file source code safely
app.get('/api/file', (req, res) => {
  const requested = String(req.query.path || '');
  const files = generateBotFiles();
  const match = files.find((f) => f.path === requested);
  if (!match) {
    return res.status(404).json({ error: 'File not found' });
  }
  if (match.lang === 'gif') {
    const name = path.basename(match.path, '.gif');
    return res.json({
      path: match.path,
      lang: 'gif',
      gifUrl: `/api/emoji/${encodeURIComponent(name)}.gif`,
      size: match.content.length,
    });
  }
  return res.json({
    path: match.path,
    lang: match.lang,
    content: match.content,
    size: Buffer.byteLength(match.content, 'utf8'),
  });
});

// Serve individual animated GIF emoji (real GIF89a)
app.get('/api/emoji/:name.gif', (req, res) => {
  const emojiName = String(req.params.name || '').replace(/[^a-z0-9_]/gi, '');
  const exists = ANIMATED_EMOJIS.some((e) => e.name === emojiName);
  if (!exists) {
    return res.status(404).end();
  }
  const gif = getEmojiGif(emojiName);
  res.setHeader('Content-Type', 'image/gif');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(gif);
});

// Direct ZIP download endpoint
app.get('/api/download-zip', (_req, res) => {
  const zip = getZipBuffer();
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="CleedBot.zip"');
  res.setHeader('Content-Length', String(zip.length));
  res.send(zip);
});

// Serve static PWA frontend (HTML, CSS, Vanilla JS)
app.use(express.static(publicDir, {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('sw.js')) {
      res.setHeader('Service-Worker-Allowed', '/');
      res.setHeader('Cache-Control', 'no-cache');
    } else if (filePath.endsWith('manifest.json')) {
      res.setHeader('Content-Type', 'application/manifest+json');
    }
  },
}));

// SPA fallback to public/index.html
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API route not found' });
  }
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`CleedBot PWA Studio listening on http://localhost:${PORT}`);
});
