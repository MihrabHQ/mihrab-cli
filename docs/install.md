# Install Mihrab

There are three things to install. Most people need one, or two together.

| What | For | Go to |
|---|---|---|
| **The server** | A page with the times on your home network, a calendar, and times for other apps | [Servers and NAS](#the-server) |
| **The program** | The times in a terminal or a status bar | [Linux, macOS and Windows](#the-program) |
| **The Nextcloud app** | The times on Nextcloud's dashboard, and the Quran in music players. It takes its times from the server or the program | [Nextcloud](#nextcloud) |

On a phone or a computer with a screen, you may want the [Mihrab app](https://github.com/MihrabHQ/Mihrab#install) itself.

## The server

Every home server below runs the same container, on 64-bit Intel, AMD or ARM. Wherever this guide says *the Compose file*, it is this one, with your own city in it:

```yaml
services:
  mihrab:
    image: ghcr.io/mihrabhq/mihrab-cli:latest
    restart: unless-stopped
    read_only: true
    command: ["serve", "--host", "0.0.0.0"]
    environment:
      MIHRAB_CITY: Stockholm
      # MIHRAB_COUNTRY: GB     # where several cities share the name, such as London
      # MIHRAB_AUTO_SYNC: "1"  # look on GitHub once a week for newer timetables and versions
    ports:
      - "3847:3847"
    volumes:
      - cache:/home/node/.cache/mihrab
volumes:
  cache:
```

Afterwards, open `http://<the server's address>:3847`. Without a city, or with one it does not find, it starts all the same and lets you choose on that page.

It has no sign-in and shows nothing about you but the city. Keep it on your home network, or put it behind a proxy with a sign-in of its own.

| Your server | |
|---|---|
| HexOS | [HexOS](#hexos) |
| TrueNAS | [TrueNAS](#truenas) |
| Docker, Raspberry Pi | [Docker](#docker) |
| Unraid | [Unraid](#unraid) |
| Synology | [Synology](#synology) |
| CasaOS, ZimaOS | [CasaOS](#casaos-and-zimaos) |
| Portainer | [Portainer](#portainer) |
| Home Assistant | [Home Assistant](#home-assistant) |
| Kubernetes | [Kubernetes](#kubernetes) |
| Linux without Docker | [A Linux service](#a-linux-service) |

Already running? [Update it](#update).

### HexOS

Mihrab is [waiting to be taken into the HexOS catalogue](https://github.com/eshtek/hexos-app-catalog/pull/318). Once it is there, it installs from **Apps** like any other. Until then it goes in through TrueNAS, which HexOS runs on:

1. In HexOS, open **Settings → TrueNAS** and press **TrueNAS**.
2. The browser may warn about the certificate, because TrueNAS makes its own. On your own network, go on to the page.
3. Sign in as `truenas_admin`, with your server's password.
4. Follow [TrueNAS](#truenas) from step 1.

HexOS then lists it under **Installed apps** as *mihrab*, marked *Custom*. When the catalogue has it, delete this one in TrueNAS first: both use port 3847.

HexOS's own **Custom Install** (Expert Mode) is meant for testing a script. It puts Mihrab in under the name of the app whose page you started from, so it is not for keeping.

### TrueNAS

For TrueNAS 24.10 and later.

1. **Apps → Discover Apps**.
2. The **⋮** beside **Custom App**, then **Install via YAML**.
3. **Name**: `mihrab`. **Custom Config**: the Compose file above, and these lines after it, which give the app its **Web UI** button:

   ```yaml
   x-portals:
     - name: Web UI
       scheme: http
       host: 0.0.0.0
       port: 3847
       path: /
   ```
4. **Save**. It shows as *Running* within a minute.

To change the city later, select the app and press **Edit**. To remove it, press **Delete**.

TrueNAS keeps no picture for an app put in this way, and shows a general one, as HexOS does. For Mihrab's own, paste this in **System → Shell** and load the page again. It writes one line in TrueNAS's notes on the app, and leaves the notes as they were in a `.bak` file beside them; pressing **Edit** on the app may take the picture away again.

```sh
sudo sh -c 'cd /mnt/.ix-apps && I=https://mihrab.elghamri.se/assets/img/icon.png && sed -i.bak "/^\"metadata\":/a\  \"icon\": \"$I\"" app_configs/mihrab/metadata.yaml && sed -i.bak "/^\"mihrab\":/,/^  \"metadata\":/s|^  \"metadata\":|&\n    \"icon\": \"$I\"|" metadata.yaml'
```

### Docker

With Compose, save the Compose file as `compose.yaml` in a folder of its own, and there:

```sh
docker compose up -d
```

Or without Compose:

```sh
docker run -d --name mihrab --restart unless-stopped --read-only \
  -p 3847:3847 -e MIHRAB_CITY=Stockholm \
  -v mihrab_cache:/home/node/.cache/mihrab \
  ghcr.io/mihrabhq/mihrab-cli serve --host 0.0.0.0
```

A Raspberry Pi needs a 64-bit system: `uname -m` says `aarch64`.

### Unraid

1. **Docker → Add Container**, and turn on **Advanced View** at the top right.
2. **Name**: `mihrab`. **Repository**: `ghcr.io/mihrabhq/mihrab-cli:latest`. **Network Type**: Bridge.
3. **Post Arguments**: `serve --host 0.0.0.0`.
4. **Add another Path, Port, Variable, Label or Device**, twice:
   - a **Port**: container port `3847`, host port `3847`
   - a **Variable**: key `MIHRAB_CITY`, value your city
5. **Apply**.

### Synology

Needs **Container Manager**, which came with DSM 7.2, on a 64-bit model.

1. In **File Station**, make a folder `mihrab` in the shared folder `docker`.
2. **Container Manager → Project → Create**. Name it `mihrab` and choose that folder.
3. Choose **Create docker-compose.yml**, paste the Compose file, and finish the wizard.

### CasaOS and ZimaOS

1. **App Store → Custom Install**.
2. **Import**, paste the Compose file, and **Submit**.
3. Look through what it filled in, and **Install**.

### Portainer

1. **Stacks → Add stack**. Name it `mihrab`.
2. In the **Web editor**, paste the Compose file.
3. **Deploy the stack**.

### Home Assistant

For Home Assistant OS, as an app (called an add-on in older versions):

1. **Settings → Apps → Install app**, then the menu and **Repositories**.
2. Add `https://github.com/MihrabHQ/mihrab-cli`.
3. Open **Mihrab Prayer Times**, press **Install**, then **Start**.

It uses the place set in Home Assistant, and makes its sensors by itself where the Mosquitto broker is installed. [More about it](../homeassistant-addon/DOCS.md). For Home Assistant in a container, run the server with [Docker](#docker) and [connect the two](homelab.md#2-home-assistant).

### Kubernetes

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: mihrab
spec:
  replicas: 1
  selector:
    matchLabels: { app: mihrab }
  template:
    metadata:
      labels: { app: mihrab }
    spec:
      securityContext:
        fsGroup: 1000
      containers:
        - name: mihrab
          image: ghcr.io/mihrabhq/mihrab-cli:latest
          args: ["serve", "--host", "0.0.0.0"]
          env:
            - { name: MIHRAB_CITY, value: Stockholm }
          ports:
            - containerPort: 3847
          readinessProbe:
            httpGet: { path: /health, port: 3847 }
          securityContext:
            runAsNonRoot: true
            runAsUser: 1000
            readOnlyRootFilesystem: true
          volumeMounts:
            - { name: cache, mountPath: /home/node/.cache/mihrab }
      volumes:
        - name: cache
          emptyDir: {}
---
apiVersion: v1
kind: Service
metadata:
  name: mihrab
spec:
  selector: { app: mihrab }
  ports:
    - port: 3847
```

Other pods reach it at `http://mihrab.<namespace>:3847`.

### A Linux service

Install [the program](#linux) as root, which puts it in `/usr/local/bin` where the service can reach it, and put this in `/etc/systemd/system/mihrab.service`:

```ini
[Unit]
Description=Mihrab prayer times
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/local/bin/mihrab serve --host 0.0.0.0
Environment=MIHRAB_CITY=Stockholm
Environment=HOME=/var/lib/mihrab
StateDirectory=mihrab
DynamicUser=yes
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Then, as root:

```sh
systemctl daemon-reload
systemctl enable --now mihrab
```

It runs as a user of its own that can write nowhere but in `/var/lib/mihrab`. If it does not start, `journalctl -u mihrab` says why.

## The program

A program that needs nothing else. One line installs it, and `mihrab update` updates it. To take it by hand instead, each [release](https://github.com/MihrabHQ/mihrab-cli/releases/latest) has them all, with `SHA256SUMS.txt`.

### Linux

```sh
curl -fsSL https://raw.githubusercontent.com/MihrabHQ/mihrab-cli/main/install.sh | sh
```

The same line on every Linux, 64-bit Intel, AMD or ARM: it takes the right program, holds it to its checksum, and puts it in `~/.local/bin`, or in `/usr/local/bin` when run as root. On Alpine, `apk add libstdc++` first. If your terminal does not look in that folder yet, it says which line to add.

### macOS

The same line as on [Linux](#linux), on Apple silicon and Intel.

### Windows

In PowerShell:

```powershell
irm https://raw.githubusercontent.com/MihrabHQ/mihrab-cli/main/install.ps1 | iex
```

It goes to `%LOCALAPPDATA%\Programs\mihrab`, and is put on your `Path`.

### Remove it

On Linux and macOS, the same line ending in `| sh -s -- uninstall`. On Windows, delete that folder.

### Set your city once

```sh
mihrab init
```

What it can do from there is in the [README](../README.md#quick-start).

## Nextcloud

The [Mihrab app for Nextcloud](https://github.com/MihrabHQ/mihrab-nextcloud) needs Nextcloud 32 to 35.

1. **[Install the app](https://github.com/MihrabHQ/mihrab-nextcloud#install-it)**. It is not in Nextcloud's app store yet, so it is unpacked into a folder.
2. **Give it its times**, under **Administration settings → Mihrab**, in one of two ways:
   - with the server from this guide running: **Look for it**. It looks at the usual addresses, and on HexOS and TrueNAS on the machine itself. If it finds nothing, write `http://<the server's address>:3847`
   - without a server: **Download and use it** puts the program on the machine Nextcloud runs on.
3. Everyone chooses their own city in the app.

[Connecting the two, step by step](https://github.com/MihrabHQ/mihrab-nextcloud/blob/main/docs/connect.md): which address, which way suits which Nextcloud, and what to do when it does not connect.

## Update

| What you have | How it is updated |
|---|---|
| The program, on Linux, macOS or Windows | `mihrab update` |
| Installed before 0.2.0 | [the install line](#the-program), once: `mihrab update` came with 0.2.0 |
| A Linux service | as root: `mihrab update && systemctl restart mihrab` |
| Docker Compose | in its folder: `docker compose pull && docker compose up -d` |
| Docker without Compose | `docker pull ghcr.io/mihrabhq/mihrab-cli`, `docker rm -f mihrab`, then the [`docker run`](#docker) line again |
| HexOS, TrueNAS | **Update**, on the app, when it is offered |
| Unraid | **Docker → Check for Updates**, then **apply update** |
| Synology | **Container Manager → Image**: **Update available** beside the image, **Update**. Then **Project → mihrab**: stop it, and **Build** |
| CasaOS, ZimaOS | the menu on the app: **Check then update** |
| Portainer | the stack: **Editor → Update the stack**, with **Re-pull image and redeploy** on |
| Home Assistant | **Update**, under **Settings**, when it is offered |
| Kubernetes | `kubectl rollout restart deployment mihrab` |
| The Nextcloud app, and the program it keeps | **Administration settings → Mihrab → Update** ([more](https://github.com/MihrabHQ/mihrab-nextcloud#update-it)) |

Your city and settings stay as they are.

**To hear of a new version**, start the server with `MIHRAB_AUTO_SYNC=1`: once a week it looks on GitHub for newer timetables and for a newer version, and then says so at the foot of its page. `mihrab update --check` looks without changing anything. Otherwise Mihrab never asks.

## When it does not work

- **Does it answer?** `http://<the server's address>:3847/health` shows its version, place and where the times come from.
- **The page does not open from another machine.** The server was started without `--host 0.0.0.0`, or its port is not open.
- **"port is already allocated"**: something else uses 3847. Write another number first in the port line, such as `"3850:3847"`, and use that one in the address.
- **The wrong city, or a page that asks for one.** Several cities share the name: add `MIHRAB_COUNTRY`, such as `GB`. Or give the place itself, with `MIHRAB_LAT` and `MIHRAB_LON`.
- **`exec format error`**: the machine is 32-bit, and there is no Mihrab for it.

The menus of TrueNAS, Unraid, Synology, CasaOS, Portainer and Home Assistant are written from their own guides, and change now and then. If a step here is wrong, [say so](https://github.com/MihrabHQ/mihrab-cli/issues).
