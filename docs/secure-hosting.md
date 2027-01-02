# Secure hosting (WSS)

By default a Freewrite host serves collaborators over plain `ws://`: fine on a
home network, but anything sent over the internet can be read along the way.
Secure hosting serves `wss://` instead, so everything between you and your
collaborators is encrypted.

It also matters for the web version: a page loaded over `https://` (like the
online Freewrite) is not allowed to connect to a `ws://` server, only to
`wss://`.

Encryption needs a **certificate**: a file that proves the server really is,
say, `writers.example.com`. Collaborators' apps check it, so it must:

- be issued by an authority they trust (a free one like Let's Encrypt is fine),
- name the address they use to connect (`wss://writers.example.com:1234`),
- still be valid (not expired).

The desktop app can get one for you (**Automatic certificate**, below). The
other options use a **name** (a domain or a free dynamic-DNS name) that points
to your computer. Pick whichever fits you.

> **Why not a self-signed certificate?** Freewrite would accept it, but every
> collaborator's browser or app would refuse to connect unless each of them
> installs and trusts it by hand. One of the options below is less work.

---

## Automatic certificate (desktop app)

No domain name and no files: Freewrite gets a free
[Let's Encrypt](https://letsencrypt.org) certificate for your **public IP
address**, using [Caddy](https://caddyserver.com).

1. In Settings > Server > Hosting (or the Collaborate dialog), turn on
   **Secure hosting (WSS)**, then **Automatic certificate**.
2. Turn on **Automatic port forwarding (UPnP)**, or forward port **443** on your
   router by hand to this computer, to the port shown while hosting (443, or
   8443 when 443 can't be used, as on most Linux systems).
3. **Host** as usual. After a few seconds the dialog shows the address to share:
   `wss://` followed by your public IP address, with no port.

Good to know:

- **Port 443 must reach your computer from the internet.** Let's Encrypt
  connects to it to check that the address is yours, and no other port works.
  If your provider shares one address between customers ("double NAT"), or
  another device already uses port 443, use a tunnel (Option 3) instead.
- **Your IP address becomes public.** Every certificate is listed in public
  logs, for good. Use another option if you don't want that.
- The first time, Freewrite downloads Caddy (about 18 MB) from its GitHub
  releases and checks it against a known checksum. Your firewall may ask
  whether to let Caddy accept connections: allow it.
- These certificates last about 6 days. Caddy renews them while you host.
- When your provider gives you another IP address, stop and host again, and
  share the new address.
- Freewrite still listens on the host port over plain `ws://`, for this computer
  and teammates on your own network. Don't forward that port, so that everyone
  outside uses the encrypted address. If a certificate can't be had, that part
  keeps working.

## Option 1: a free certificate, used by Freewrite directly

Best when you already forward a port to your computer (by hand, or with
**Automatic port forwarding (UPnP)** in Settings > Server).

1. **Get a name.** Either a domain you own, or a free dynamic-DNS name such as
   [DuckDNS](https://www.duckdns.org) or [No-IP](https://www.noip.com), pointed
   at your public address (shown in the Host menu while hosting).
2. **Get a certificate** for that name from [Let's Encrypt](https://letsencrypt.org):
   - Windows: [win-acme](https://www.win-acme.com). Choose to save the
     certificate as **PEM files**.
   - macOS / Linux: [Certbot](https://certbot.eff.org).
   - If you can't open port 80 for the check, use the **DNS challenge**: many
     DNS and dynamic-DNS providers (DuckDNS included) have a plugin for it.
3. **In Freewrite**, open Settings > Server > Hosting:
   - turn on **Secure hosting (WSS)**,
   - **Certificate**: the file *with the chain* (Certbot: `fullchain.pem`),
   - **Private key**: the key file (Certbot: `privkey.pem`).

   Freewrite checks them straight away and tells you if something is wrong
   (wrong file, key that doesn't match, expired, protected by a passphrase…).
4. **Host** as usual, with **Secure connection (WSS)** ticked. Share
   `wss://your-name:PORT`. Your own app connects through `wss://localhost`.

Certificates from Let's Encrypt last a few months and the tools above renew
them automatically. Stop and start hosting after a renewal to pick up the new
files.

**Certbot on Linux/macOS:** the key is only readable by root. Copy both files
somewhere your user can read (and re-copy after renewals, e.g. with a Certbot
`--deploy-hook`), rather than running Freewrite as root.

## Option 2: a reverse proxy that handles certificates for you

Best if you'd rather not manage certificate files. [Caddy](https://caddyserver.com)
gets and renews certificates by itself:

1. Point your name at your public address, and forward ports **80 and 443**
   to your computer (instead of Freewrite's port).
2. Install Caddy and use this `Caddyfile`:

   ```
   writers.example.com {
       reverse_proxy localhost:1234
   }
   ```

3. In Freewrite, keep **Secure hosting off** and host on port 1234 as usual.
   Caddy encrypts the connection and passes it on.
4. Share `wss://writers.example.com` (no port).

## Option 3: a tunnel (no port forwarding at all)

Best when you can't change your router, or your provider shares one public
address between customers (UPnP then reports "double NAT").

- **Cloudflare Tunnel** (free): with
  [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
  installed, host in Freewrite with Secure hosting off, then run

  ```
  cloudflared tunnel --url http://localhost:1234
  ```

  It prints an `https://….trycloudflare.com` address: share it as
  `wss://….trycloudflare.com`. The address changes each run unless you set up a
  named tunnel on your own domain.
- **Tailscale**: if all collaborators join your tailnet,
  `tailscale cert <machine>.<tailnet>.ts.net` writes a certificate and key you
  can pick in Freewrite (Option 1, step 3). Share
  `wss://<machine>.<tailnet>.ts.net:1234`. HTTPS certificates must be enabled
  in the tailnet's admin settings first.

---

## Standalone server

The standalone server (`pnpm run server`, `apps/server`) serves `wss://` when both
of these are set to PEM files:

```
FREEWRITE_TLS_CERT=/path/to/fullchain.pem \
FREEWRITE_TLS_KEY=/path/to/privkey.pem \
PORT=1234 pnpm run server
```

It checks the files the same way as the desktop app, and stops with a clear
message if they can't be used.

## When something goes wrong

| Message | What to do |
| --- | --- |
| *Let's Encrypt couldn't connect to this computer* | Port 443 doesn't reach you: check the forward on your router and your firewall. Some providers block it: use a tunnel. |
| *Let's Encrypt is refusing new requests…* | Too many tries for this address. Wait a few hours. |
| *The private key does not belong to this certificate* | Pick the key that was created with this certificate. |
| *The certificate file holds a private key* (or the reverse) | The two files are swapped. |
| *The private key is protected by a passphrase* | Export the key without one (win-acme and Certbot do this by default). |
| *The certificate expired* | Renew it, then host again. |
| *…is for a different name* (collaborator side) | They must connect with a name the certificate lists, shown in the Host menu. |
| *…isn't from a trusted authority* (collaborator side) | The certificate is self-signed or from a private authority. Use one of the options above. |
| *This page is loaded over https, so your browser blocks…* | The host must use secure hosting (or a tunnel) and share a `wss://` address. |
