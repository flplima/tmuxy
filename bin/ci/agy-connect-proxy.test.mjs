import http from 'node:http';
import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ALLOWED_HOSTS,
  createConnectProxy,
  isAllowedConnect,
  parseConnectTarget,
} from './agy-connect-proxy.mjs';

describe('agy-connect-proxy allowlist and authority parsing', () => {
  it('defines the exact 5 Google API hosts required by Antigravity CLI', () => {
    expect([...ALLOWED_HOSTS].sort()).toEqual([
      'aicode.googleapis.com',
      'cloudcode-pa.googleapis.com',
      'daily-cloudcode-pa.googleapis.com',
      'oauth2.googleapis.com',
      'www.googleapis.com',
    ]);
  });

  it('parses valid host:port targets and normalizes uppercase hostnames', () => {
    expect(parseConnectTarget('aicode.googleapis.com:443')).toEqual({
      host: 'aicode.googleapis.com',
      port: 443,
    });
    expect(parseConnectTarget('DAILY-CLOUDCODE-PA.GOOGLEAPIS.COM:443')).toEqual({
      host: 'daily-cloudcode-pa.googleapis.com',
      port: 443,
    });
    expect(parseConnectTarget('oauth2.googleapis.com:8443')).toEqual({
      host: 'oauth2.googleapis.com',
      port: 8443,
    });
  });

  it('rejects empty, malformed, IP-literal, and non-authority strings', () => {
    const malformed = [
      '',
      null,
      undefined,
      'aicode.googleapis.com',
      'aicode.googleapis.com:',
      ':443',
      'aicode.googleapis.com:0',
      'aicode.googleapis.com:0443',
      'aicode.googleapis.com:65536',
      'aicode.googleapis.com:443:443',
      'https://aicode.googleapis.com:443',
      'aicode.googleapis.com:443/v1',
      'user@aicode.googleapis.com:443',
      '.aicode.googleapis.com:443',
      'aicode.googleapis.com.:443',
      'aicode..googleapis.com:443',
      '-aicode.googleapis.com:443',
      '127.0.0.1:443',
      '142.250.72.10:443',
      '[::1]:443',
      '[2001:4860:4860::8888]:443',
    ];
    for (const bad of malformed) {
      expect(parseConnectTarget(bad), String(bad)).toBeNull();
      expect(isAllowedConnect(bad), String(bad)).toBe(false);
    }
  });

  it('allows CONNECT only on port 443 to the exact allowlisted hosts', () => {
    for (const host of ALLOWED_HOSTS) {
      expect(isAllowedConnect(`${host}:443`)).toBe(true);
      expect(isAllowedConnect(`${host.toUpperCase()}:443`)).toBe(true);
      expect(isAllowedConnect(`${host}:80`)).toBe(false);
      expect(isAllowedConnect(`${host}:8443`)).toBe(false);
    }

    const forbidden = [
      'github.com:443',
      'api.github.com:443',
      'example.com:443',
      'lh3.googleusercontent.com:443',
      'play.googleapis.com:443',
      'storage.googleapis.com:443',
      'googleapis.com:443',
      'aicode.googleapis.com.evil.com:443',
      'sub.aicode.googleapis.com:443',
      'evil-aicode.googleapis.com:443',
    ];
    for (const target of forbidden) {
      expect(isAllowedConnect(target), target).toBe(false);
    }
  });
});

describe('agy-connect-proxy loopback HTTP and CONNECT server', () => {
  const servers = [];
  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (s) =>
          new Promise((resolve) => {
            s.close(() => resolve());
          }),
      ),
    );
  });

  function listenLoopback(server) {
    servers.push(server);
    return new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        resolve(server.address().port);
      });
    });
  }

  function rawRequest(port, payload) {
    return new Promise((resolve, reject) => {
      const sock = net.connect(port, '127.0.0.1', () => {
        sock.write(payload);
      });
      const chunks = [];
      sock.on('data', (c) => chunks.push(c));
      sock.on('end', () => {
        sock.destroy();
        resolve(Buffer.concat(chunks).toString('utf8'));
      });
      sock.on('close', () => {
        resolve(Buffer.concat(chunks).toString('utf8'));
      });
      sock.on('error', reject);
    });
  }

  it('answers 200 ok on GET /healthz and 403 on every other plain HTTP request', async () => {
    const port = await listenLoopback(createConnectProxy({ log: () => {} }));

    const health = await new Promise((resolve, reject) => {
      http
        .get({ host: '127.0.0.1', port, path: '/healthz' }, (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => (body += chunk));
          res.on('end', () => resolve({ status: res.statusCode, body }));
        })
        .on('error', reject);
    });
    expect(health).toEqual({ status: 200, body: 'ok' });

    const plainProxy = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          method: 'GET',
          path: 'http://aicode.googleapis.com/v1',
          headers: { host: 'aicode.googleapis.com' },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        },
      );
      req.on('error', reject);
      req.end();
    });
    expect(plainProxy).toBe(403);
  });

  it('rejects disallowed CONNECT targets with HTTP/1.1 403 Forbidden and closes the socket', async () => {
    let connectCalled = false;
    const port = await listenLoopback(
      createConnectProxy({
        log: () => {},
        connect: () => {
          connectCalled = true;
          throw new Error('must not dial disallowed upstream');
        },
      }),
    );

    for (const target of [
      'api.github.com:443',
      'example.com:443',
      'aicode.googleapis.com:8443',
      'aicode.googleapis.com.evil.com:443',
    ]) {
      const resp = await rawRequest(port, `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
      expect(resp).toBe('HTTP/1.1 403 Forbidden\r\n\r\n');
    }
    expect(connectCalled).toBe(false);
  });

  it('tunnels bytes when CONNECT names an allowlisted host on port 443', async () => {
    const echoUpstream = net.createServer((sock) => {
      sock.on('data', (chunk) => {
        sock.end(`echo:${chunk.toString('utf8')}`);
      });
    });
    const upstreamPort = await listenLoopback(echoUpstream);

    const dialed = [];
    const proxyPort = await listenLoopback(
      createConnectProxy({
        log: () => {},
        connect: (port, host, onConnect) => {
          dialed.push({ host, port });
          return net.connect(upstreamPort, '127.0.0.1', onConnect);
        },
      }),
    );

    const reply = await new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1',
        port: proxyPort,
        method: 'CONNECT',
        path: 'aicode.googleapis.com:443',
      });
      req.on('connect', (res, socket) => {
        expect(res.statusCode).toBe(200);
        const chunks = [];
        socket.on('data', (c) => chunks.push(c));
        socket.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        socket.write('tls-client-hello');
      });
      req.on('error', reject);
      req.end();
    });

    expect(dialed).toEqual([{ host: 'aicode.googleapis.com', port: 443 }]);
    expect(reply).toBe('echo:tls-client-hello');
  });
});
