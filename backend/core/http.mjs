export function sendJson(res, status, data) {
  try {
    if (!res.headersSent) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    }
  } catch (e) {
    console.error('[Wiki API] Błąd wysyłania odpowiedzi JSON:', e);
  }
}

export function getBody(req, res) {
  return new Promise((resolve, reject) => {
    let body = '';
    const bodyTimeout = setTimeout(() => {
      req.destroy();
      reject(new Error('BODY_TIMEOUT'));
    }, 30000);
    req.on('data', chunk => {
      body += chunk.toString();
      if (body.length > 10 * 1024 * 1024) {
        clearTimeout(bodyTimeout);
        req.destroy();
        sendJson(res, 413, { error: 'Zapytanie zbyt duze. Maksymalny rozmiar to 10 MB.' });
        return reject(new Error('REQUEST_TOO_LARGE'));
      }
    });
    req.on('end', () => {
      clearTimeout(bodyTimeout);
      if (!body || !body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (e) {
        console.warn('[Wiki API Warning] Blad parsowania JSON body:', e.message, 'Przekazana tresc:', body.slice(0, 100));
        resolve({});
      }
    });
  });
}
