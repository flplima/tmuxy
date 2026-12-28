**The tmuxy server gives whoever reaches it a shell as you, so never put it on a routable address without authentication and encryption.**

If you use the desktop app on macOS or Linux, you do not need `tmuxy` on the remote box at all: it drives bare `tmux` over SSH. To reach a machine from a browser or your phone instead, run `tmuxy server` using one of the five ways below, safest first.

## Desktop app over SSH (no remote install)

The remote host only needs SSH and **tmux 3.2 or newer** (`tmux -V`). Nothing else goes on the server.

1. Open the tmuxy desktop app on your laptop or desktop.
2. Open the session menu and pick **Connect over SSH…**, or run this in a pane:

   ```sh
   tmuxy session connect user@host
   # add --socket default to attach to your existing tmux server there
   ```

It checks SSH and `tmux -V`, saves the server under _Servers_ in the session menu, and attaches. To keep that host in its own OS window, open a new window (`Cmd+N` on macOS, `Ctrl+Shift+N` on Linux) and use **Another machine over SSH**.

## The default: this machine only

The rest of this page is about `tmuxy server`, which serves the web UI over HTTP. The desktop app serves no HTTP at all.

`tmuxy server` listens on `127.0.0.1:9000`. Only programs on the same machine reach it, and an SSH tunnel can bring the port to you. No password is needed there.

Any other `--host` puts a shell on the network. The server refuses to start on one unless you give it a password or pass `--no-auth`. A `--host` that is not an IP address is an error.

| Flag                    | What it does                                                                                                          |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `--host <ip>`           | Address to listen on (default `127.0.0.1`)                                                                            |
| `--port <n>`            | Port to listen on (default `9000`)                                                                                    |
| `--password <pw>`       | HTTP Basic auth on every route. Any username works, only the password is checked                                      |
| `TMUXY_PASSWORD`        | Same as `--password`, but the secret stays out of `ps`                                                                |
| `--no-auth`             | Serve a routable address with no password. Only where everyone who can reach the port may already run commands as you |
| `--allowed-host <name>` | A hostname requests may use besides loopback ones. Repeatable. Also `TMUXY_ALLOWED_HOSTS`, comma-separated            |

## 1. SSH tunnel (safest)

SSH gives you login, encryption and access control, and tmuxy stays on loopback.

1. On the remote machine, start the server. It listens on `127.0.0.1`.

   ```sh
   tmuxy server
   ```

2. On your own machine, open the tunnel.

   ```sh
   # -N: no remote shell, just the tunnel
   ssh -N -L 9000:localhost:9000 you@remote-host
   ```

3. Open `http://localhost:9000` in your browser.

If port 9000 is taken on your machine, pick another local one, like `-L 9001:localhost:9000`, and open `http://localhost:9001`.

## 2. Tailscale Serve (best for a phone)

Tailscale Serve gives your machine a real HTTPS address inside your tailnet, while `tmuxy server` stays on `127.0.0.1`. Nothing binds to `0.0.0.0` or leaves your tailnet.

Phone browsers also need HTTPS for home-screen install (PWA), Web Push notifications, and the mic key (dictation). Over plain HTTP to a VPN IP, browsers turn those off.

1. Turn on MagicDNS and HTTPS certificates in your Tailscale admin console.
2. Start tmuxy on loopback and allow your machine's Tailscale hostname (something like `mybox.tail1234.ts.net`):

   ```sh
   tmuxy server --port 9000 --allowed-host mybox.tail1234.ts.net
   ```

3. Proxy HTTPS to it with Tailscale Serve:

   ```sh
   tailscale serve --bg --https=443 http://127.0.0.1:9000
   ```

4. Open `https://mybox.tail1234.ts.net` on your phone.

Tailscale Serve keeps your `*.ts.net` name in the `Host` header, and streams `/events` without buffering. Without `--allowed-host`, the page loads, every API route answers 403, and the app says the request Host is not this server.

### Passwords and who can get in

On `127.0.0.1`, `tmuxy server` does not ask for a password or `--no-auth`. Tailscale Serve does not add a login prompt either. Any device on your tailnet that can reach this machine (under your Tailscale ACLs) can open the page and get a shell as you.

- If your tailnet only has your own devices, running without a password is fine.
- If other people share the tailnet and ACLs do not isolate this machine, set a password:

  ```sh
  TMUXY_PASSWORD='pick-a-long-one' tmuxy server --port 9000 --allowed-host mybox.tail1234.ts.net
  ```

  Basic auth works on loopback too, and HTTPS encrypts it on the wire. Note that tmuxy sees every proxied request from `127.0.0.1`, so the wrong-password delay is shared by everyone hitting the proxy.

Do not use `tailscale funnel` for tmuxy. Funnel opens the port to the public internet.

`tailscale serve --bg` stays configured across restarts. Pair it with `tmuxy server install --allowed-host mybox.tail1234.ts.net` to keep tmuxy running after logout and reboot too.

To check or turn off the Tailscale proxy:

```sh
# see what Tailscale is serving
tailscale serve status

# turn off the HTTPS proxy on port 443
tailscale serve --https=443 off

# or clear every serve rule on this machine
tailscale serve reset
```

## 3. A VPN over plain HTTP (WireGuard or Tailscale IP)

Use this if you use WireGuard or another VPN without a built-in HTTPS proxy. The VPN encrypts the traffic and decides who is on it. Bind tmuxy to the VPN address only.

1. Set up the VPN between your devices and the machine that runs tmuxy.
2. Find the machine's VPN address (with Tailscale, `tailscale ip -4`).
3. Start the server on that address, with a password.

   ```sh
   # <vpn address> is something like 100.x.y.z
   TMUXY_PASSWORD='pick-a-long-one' tmuxy server --host <vpn address>
   ```

4. On your phone or laptop, open `http://<vpn address>:9000`. The browser asks for a password: type anything as the username, then the password.

Reaching it by a VPN hostname instead of the address? Add `--allowed-host my-machine` (the name you type in the browser). Without it the page loads but every API route answers 403, and the app says the request Host is not this server.

Use `--no-auth` here only when nobody else is on that VPN. The server prints a warning at startup.

Plain HTTP works fine for typing into your session, but phone browsers will block push notifications and the mic key. For those, use Tailscale Serve (above) or a TLS reverse proxy (below).

## 4. A reverse proxy with TLS

Use this when you want a real HTTPS name. The proxy ends TLS and checks who you are. tmuxy stays on `127.0.0.1:9000`.

1. Point a DNS name (say `tmux.example.com`) at the machine.
2. Start tmuxy and tell it the public name.

   ```sh
   tmuxy server --allowed-host tmux.example.com
   ```

3. Put a proxy in front, using one of the two configs below.
4. Open `https://tmux.example.com`.

What the proxy has to get right:

- **Pass the original `Host` header.** The server checks it against the `Origin` of every request. A changed `Host` makes every API call fail with 403.
- **Do not buffer responses.** The page gets its updates over a server-sent events stream at `/events`. A buffering proxy holds it back and the screen freezes.
- **Allow a long read.** The stream stays open. The server sends a ping every second, but a short read timeout still cuts idle links.
- **Do your own login and rate limiting.** The server sees only the proxy as the peer, so its wrong-password delay is shared by everyone behind it. It does not trust `X-Forwarded-For`.

### Caddy

Make a password hash first, then paste it into the file:

```sh
caddy hash-password
```

```caddyfile
tmux.example.com {
	# the username is "you"; the hash is from the command above
	basic_auth {
		you PASTE_THE_HASH_HERE
	}

	reverse_proxy 127.0.0.1:9000 {
		# send each event to the browser as it arrives
		flush_interval -1
	}
}
```

Caddy gets the certificate on its own and passes `Host` through unchanged.

### nginx

Make the password file first (it needs `htpasswd` from apache2-utils or httpd-tools):

```sh
sudo htpasswd -c /etc/nginx/tmuxy.htpasswd you
```

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name tmux.example.com;

    # certificate paths: use your own (certbot writes these by default)
    ssl_certificate     /etc/letsencrypt/live/tmux.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/tmux.example.com/privkey.pem;

    auth_basic           "tmuxy";
    auth_basic_user_file /etc/nginx/tmuxy.htpasswd;

    location / {
        proxy_pass http://127.0.0.1:9000;
        proxy_http_version 1.1;
        proxy_set_header Connection "";

        # keep the name (and port) the browser used
        proxy_set_header Host $http_host;

        # server-sent events: no buffering, a long read timeout
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }
}

server {
    listen 80;
    server_name tmux.example.com;
    return 301 https://$host$request_uri;
}
```

`http2 on;` needs nginx 1.25.1 or newer. On an older nginx, write `listen 443 ssl http2;` instead.

## 5. A password on a trusted LAN

Plain HTTP on your home network. Fine for a quick look from the couch. Not fine on shared Wi-Fi.

```sh
# 0.0.0.0 listens on every interface of this machine
TMUXY_PASSWORD='pick-a-long-one' tmuxy server --host 0.0.0.0
```

Open `http://<this machine's LAN address>:9000` from the other device. To use a hostname there, add `--allowed-host <hostname>`.

Basic auth is not encryption. Over plain HTTP, the password travels as base64. Anyone on the same network can read it, and can read your terminal too. Wrong passwords also cost time: after a few, the server refuses every try from that address for a while, up to 30 seconds, even with the right password.

## What not to do

- Do not expose tmuxy on a public IP.
- Do not pass `--no-auth` on a network other people share. A container's published port counts: `-p 9000:9000` listens on every host interface.
- Do not run tmuxy as root.
- Do not run it on a shared or multi-tenant server without network isolation.
- Do not keep secrets (API keys, SSH passphrases) in sessions you reach over a network.
- Do not rely on Basic auth alone. Pair it with a tunnel, a VPN or TLS.

## Keep it running after logout and reboot

```sh
# prints every file and command, changes nothing
tmuxy server install --dry-run

# do it
tmuxy server install
```

On Linux this writes a systemd user unit at `~/.config/systemd/user/tmuxy.service` and starts it. It also runs `loginctl enable-linger`, so the server starts at boot and survives logout. `--no-linger` skips that. On macOS it writes a launchd agent that starts at login.

The install takes the same `--host`, `--port` and `--allowed-host` flags as `tmuxy server`. It never writes a password into the unit. A routable `--host` needs the password in a file, and the install refuses without it:

```sh
# the config directory is the one `tmuxy config paths` shows
echo 'TMUXY_PASSWORD=pick-a-long-one' > "<config dir>/server.env"
chmod 600 "<config dir>/server.env"

tmuxy server install --host <vpn address>
```

Run `tmuxy server install` again to update the service to the current binary and flags. `tmuxy server status` says whether it runs and whether the service is installed. `tmuxy server uninstall` stops it and removes only the file it wrote. Lingering stays on.

## Check what is listening

```sh
# Linux: expect 127.0.0.1:9000 unless you chose another address
ss -ltnp | grep 9000

# macOS
lsof -nP -iTCP:9000 -sTCP:LISTEN

# tmuxy's own view
tmuxy server status
```

A line with `0.0.0.0:9000` or `*:9000` means every interface can reach it. Make sure that is on purpose, and that a password or a firewall is in front.

## What restarts when you upgrade

Upgrading tmuxy never restarts your tmux server. tmux runs in its own process, so every shell and running program keeps going.

- **Desktop app:** close and reopen tmuxy after the upgrade. It reattaches to the same local or remote sessions.
- **Web server:** restart `tmuxy server` (or re-run `tmuxy server install`). Open browser tabs reconnect to the same tmux sessions.
- **tmux itself:** upgrading tmux is a normal tmux restart. If a session is gone, `tmuxy session restore <name>` rebuilds its layout from the autosave.

## See also

- [[Security]]
- [[Phone and Tablet]]
- [[Installation]]
- [Network exposure, in the repo docs](https://github.com/flplima/tmuxy/blob/main/docs/SECURITY-NETWORK.md)
