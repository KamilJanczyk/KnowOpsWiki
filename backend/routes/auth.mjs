import crypto from 'node:crypto';
import { ADMIN_PASSWORD, SESSION_HOURS, SESSION_TTL_MS } from '../core/config.mjs';
import { activeTokens, loginAttempts, generateToken, verifyAuth } from '../core/security.mjs';

export async function handleAuthRoutes(ctx) {
  const { req, res, reqUrl, normPath, sendJson, getBody } = ctx;
    if (normPath === '/api/login' && req.method === 'POST') {
      const clientIp = req.headers['x-real-ip'] || req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
      const now = Date.now();
      let attempts = loginAttempts.get(clientIp) || { count: 0, firstAttempt: now };
      if (now - attempts.firstAttempt > 60000) {
        attempts = { count: 0, firstAttempt: now };
      }
      if (attempts.count >= 5) {
        console.warn(`[SECURITY WARNING] Wykryto próbę Brute-Force z IP ${clientIp}`);
        return sendJson(429, { error: 'Zbyt wiele nieudanych prób logowania. Spróbuj za minutę.' });
      }

      const body = await getBody();
      let passwordMatch = false;
      if (ADMIN_PASSWORD && body.password) {
        try {
          const inputBuf = Buffer.from(String(body.password), 'utf8');
          const secretBuf = Buffer.from(ADMIN_PASSWORD, 'utf8');
          passwordMatch = inputBuf.length === secretBuf.length && crypto.timingSafeEqual(inputBuf, secretBuf);
        } catch { passwordMatch = false; }
      }
      if (passwordMatch) {
        loginAttempts.delete(clientIp);
        const token = generateToken();
        return sendJson(200, { success: true, token, sessionHours: SESSION_HOURS });
      } else {
        attempts.count += 1;
        loginAttempts.set(clientIp, attempts);
        console.warn(`[SECURITY EVENT] Nieudane logowanie z IP ${clientIp}`);
        return sendJson(401, { success: false, error: 'Nieprawidłowe hasło administratora' });
      }
    }

    if (normPath === '/api/check-auth' && req.method === 'GET') {
      const authenticated = verifyAuth(req);
      const authRequired = Boolean(ADMIN_PASSWORD);
      return sendJson(200, { authenticated, authRequired, sessionHours: SESSION_HOURS });
    }

    if (normPath === '/api/logout' && req.method === 'POST') {
      let token = '';
      const authHeader = req.headers && req.headers['authorization'] ? String(req.headers['authorization']) : '';
      if (authHeader.toLowerCase().startsWith('bearer ')) {
        token = authHeader.slice(7).trim();
      } else if (req.url) {
        try {
          const parsedUrl = new URL(req.url, `http://${req.headers?.host || 'localhost'}`);
          token = parsedUrl.searchParams.get('token') || '';
        } catch {}
      }
      if (token && activeTokens.has(token)) {
        activeTokens.delete(token);
      }
      return sendJson(200, { success: true });
    }
  return false;
}
