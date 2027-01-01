import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ADMIN_PASSWORD, SESSION_TTL_MS, DOCS_DIR } from './config.mjs';
import { sendJson } from './http.mjs';

export function validateExternalHttpUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch (e) {
    return { ok: false, error: "Nieprawidłowy format adresu URL." };
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    return { ok: false, error: "Dozwolone są wyłącznie protokoły HTTP i HTTPS." };
  }
  const host = parsed.hostname.toLowerCase();
  const blocked = [
    host === "localhost", host === "127.0.0.1", host === "0.0.0.0", host === "::1",
    host.startsWith("127."), host.startsWith("192.168."), host.startsWith("10."), host.startsWith("169.254."),
    /^172\.(1[6-9]|2\d|3[01])\./.test(host),
    host.endsWith(".local"), host.endsWith(".internal")
  ];
  if (blocked.some(Boolean)) {
    return { ok: false, error: "Niedozwolony adres docelowy (ochrona SSRF)." };
  }
  return { ok: true, parsed };
}

function isPathInsideDocs(targetPath, baseDir = DOCS_DIR) {
  if (!targetPath) return false;
  const resolvedTarget = path.resolve(targetPath);
  const resolvedBase = path.resolve(baseDir);
  return resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + path.sep);
}

// Atomowy zapis pliku (ochrona przed uszkodzeniem przy nagłym restarcie hosta/kontenera) + spójne uprawnienia
function atomicWriteFile(filePath, data, encoding = 'utf8') {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.tmp.${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  fs.writeFileSync(tmpPath, data, encoding);
  try {
    const resolvedTarget = path.resolve(filePath);
    const resolvedDataDir = path.resolve(DATA_DIR);
    const isDataFile = resolvedTarget.startsWith(resolvedDataDir + path.sep);
    fs.chmodSync(tmpPath, isDataFile ? 0o666 : 0o664);
  } catch (chmodErr) {}
  fs.renameSync(tmpPath, filePath);
}


export { isPathInsideDocs, atomicWriteFile };

export const activeTokens = new Map();
export const loginAttempts = new Map();
export const mutatingAttempts = new Map();

setInterval(() => {
  const now = Date.now();
  for (const [token, expiresAt] of activeTokens.entries()) {
    if (now > expiresAt) activeTokens.delete(token);
  }
}, 10 * 60 * 1000).unref();

function checkMutatingRateLimit(req, res, maxRequests = 30) {
  const clientIp = req.headers['x-real-ip'] || req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  let attempts = mutatingAttempts.get(clientIp) || { count: 0, firstAttempt: now };
  if (now - attempts.firstAttempt > 60000) {
    attempts = { count: 0, firstAttempt: now };
  }
  attempts.count += 1;
  mutatingAttempts.set(clientIp, attempts);
  if (attempts.count > maxRequests) {
    console.warn(`[SECURITY EVENT] Wykryto przekroczenie limitu operacji modyfikacji z IP ${clientIp}`);
    sendJson(429, { error: 'Przekroczono limit dozwolonych operacji zapisu/modyfikacji. Spróbuj za minutę.' });
    return false;
  }
  return true;
}

function generateToken() {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  activeTokens.set(token, { createdAt: now, lastActive: now });
  return token;
}

function verifyAuth(req) {
  if (!ADMIN_PASSWORD) {
    return true;
  }
  let token = '';
  const authHeader = req.headers && req.headers['authorization'] ? String(req.headers['authorization']) : '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (req.url) {
    try {
      const parsedUrl = new URL(req.url, `http://${req.headers?.host || 'localhost'}`);
      token = parsedUrl.searchParams.get('token') || '';
    } catch {
      token = '';
    }
  }

  if (!token) {
    return false;
  }

  const tokenData = activeTokens.get(token);
  if (!tokenData) {
    return false;
  }

  const createdAt = typeof tokenData === 'object' && tokenData.createdAt ? tokenData.createdAt : tokenData;
  const now = Date.now();
  if (now - createdAt > SESSION_TTL_MS) {
    activeTokens.delete(token);
    return false;
  }

  if (typeof tokenData === 'object') {
    tokenData.lastActive = now;
  }
  return true;
}



export { checkMutatingRateLimit, generateToken, verifyAuth };
