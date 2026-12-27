#!/usr/bin/env node
// Loopback-only HTTP CONNECT allowlist proxy for the fenced agy CI user.
//
// Runs as the GitHub runner user on 127.0.0.1, never as agy-agent. Plain HTTP
// serves only `GET /healthz`; `CONNECT` tunnels raw TLS on port 443 exclusively
// to the exact Google API hostnames Antigravity CLI uses.
import http from 'node:http';
import net from 'node:net';

export const ALLOWED_HOSTS = new Set([
  'oauth2.googleapis.com',
  'daily-cloudcode-pa.googleapis.com',
  'cloudcode-pa.googleapis.com',
  'aicode.googleapis.com',
  'www.googleapis.com',
]);

const AUTHORITY_RE = /^([a-zA-Z0-9.-]+):([1-9][0-9]{0,4})$/;

export function parseConnectTarget(authority) {
  if (typeof authority !== 'string' || authority.length === 0) return null;
  const match = AUTHORITY_RE.exec(authority);
  if (!match) return null;
  const host = match[1].toLowerCase();
  const port = Number(match[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (host.startsWith('.') || host.endsWith('.') || host.includes('..')) return null;
  if (host.startsWith('-') || host.endsWith('-')) return null;
  if (/^[0-9.]+$/.test(host)) return null;
  return { host, port };
}

export function isAllowedConnect(authority) {
  const target = parseConnectTarget(authority);
  return target !== null && target.port === 443 && ALLOWED_HOSTS.has(target.host);
}

function rejectConnect(socket) {
  socket.on('error', () => {});
  if (socket.destroyed) return;
  socket.end('HTTP/1.1 403 Forbidden\r\n\r\n', () => {
    socket.destroy();
  });
}

export function createConnectProxy({ connect = net.connect, log = console.log } = {}) {
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      return;
    }
    log(`refused HTTP ${req.method} ${(req.url ?? '').split('?')[0]}`);
    res.writeHead(403, { 'content-type': 'text/plain', connection: 'close' }).end('Forbidden');
  });

  server.on('connect', (req, clientSocket, head) => {
    const authority = req.url ?? '';
    if (!isAllowedConnect(authority)) {
      log(`refused CONNECT ${authority}`);
      rejectConnect(clientSocket);
      return;
    }
    const { host, port } = parseConnectTarget(authority);
    const upstream = connect(port, host, () => {
      if (clientSocket.destroyed) {
        upstream.destroy();
        return;
      }
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length > 0) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });

    upstream.on('error', (err) => {
      log(`upstream error (${host}:${port}): ${err.code ?? err.message}`);
      if (!clientSocket.destroyed) {
        clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n', () => clientSocket.destroy());
      }
    });
    clientSocket.on('error', () => upstream.destroy());
    clientSocket.on('close', () => upstream.destroy());
    upstream.on('close', () => clientSocket.destroy());
  });

  return server;
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href) {
  const port = Number(process.argv[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('usage: agy-connect-proxy.mjs <port>');
  }
  const server = createConnectProxy();
  server.listen(port, '127.0.0.1', () => {
    console.log(`agy-connect-proxy on 127.0.0.1:${port}`);
  });
}
