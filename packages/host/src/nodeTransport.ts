/**
 * The real network transport behind NetworkBroker. It connects to the address the broker checked
 * (never re-resolving, so DNS rebinding cannot swap it) while TLS still verifies the host name.
 */
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import type { Transport } from '@kalends/host/network';

export const nodeTransport: Transport = (req) =>
  new Promise((resolve, reject) => {
    const secure = req.url.protocol === 'https:';
    const family = isIP(req.ip);
    const host = req.url.hostname.replace(/^\[|\]$/g, '');
    const out = (secure ? httpsRequest : httpRequest)(
      {
        protocol: req.url.protocol,
        hostname: host,
        port: req.url.port === '' ? undefined : Number(req.url.port),
        path: `${req.url.pathname}${req.url.search}`,
        method: req.method,
        headers: req.headers,
        signal: req.signal,
        agent: false, // no pooled socket that was opened for a different check
        lookup: (_h, options, callback) => {
          if (typeof options === 'object' && options.all === true) {
            callback(null, [{ address: req.ip, family }]);
          } else callback(null, req.ip, family);
        },
        ...(secure && isIP(host) === 0 ? { servername: host } : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > req.maxBytes) {
            out.destroy();
            reject(new Error('too_large'));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => {
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(', ') : v;
          }
          resolve({ status: res.statusCode ?? 0, headers, body: Buffer.concat(chunks) });
        });
        res.on('error', reject);
      },
    );
    out.on('error', reject);
    out.end(req.body);
  });
