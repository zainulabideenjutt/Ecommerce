# Going live for free: Cloudflare + an Always Free server

Checked against the official docs on 2026-12-12 (links at the end). The steps have not been run on a real server yet.

In the commands, replace `example.com` with your domain. Replace anything written `<LIKE_THIS>` too.

## How it fits together

```
Customer → Cloudflare (domain, HTTPS, image cache, protection) → Tunnel → free Oracle server (the store + SQLite + uploads)
                                                                              └→ daily backup → Cloudflare R2
```

| Part | Service | Free allowance |
| --- | --- | --- |
| Domain DNS, HTTPS, cache, Tunnel | Cloudflare Free plan | Tunnel is available on all plans |
| Server that runs the store 24/7 | Oracle Cloud Always Free | 2 Arm CPUs, 12 GB RAM, 200 GB disk, 10 TB traffic a month |
| Backups | Cloudflare R2 | 10 GB |
| Email | Resend | 100 emails a day, 3,000 a month |

You still pay for the domain renewal. Oracle asks for a credit card (or a debit card that works like one) to verify you; it refuses prepaid, virtual and PIN-only debit cards. R2 also has a checkout step before first use.

### Why not Cloudflare Workers Free

- **CPU limit:** the Free plan allows 10 ms of CPU per request. Cloudflare's own docs say login and server-side rendering typically use 10–20 ms, and this store does both. Measured on 2026-12-12 with the production build on the development computer: home page 42 ms, shop 32 ms, contact page 20 ms, terms page 18 ms.
- **Database:** Workers can't use a SQLite file. Cloudflare's D1 has no interactive transactions, and the store uses about 75 of them, including checkout and stock. About 500 database calls in 46 files would need rewriting.
- **Files and images:** `sharp`, `@node-rs/argon2` and the uploads folder would all need replacements.

It stays possible later as its own project, on the $5/month plan.

---

## Step 1. Finish the project changes

- [x] **Real visitor IP.** The limits on sign-in, codes and checkout use the address from `CLIENT_IP_HEADER` (Step 6), which visitors can't fake.
- [ ] **WhatsApp.** The server sends through Meta's WhatsApp Cloud API once the account is connected in **Settings → Notifications → WhatsApp** (no extra package or `.env` value; the token is encrypted with `APP_ENCRYPTION_KEY`). The server must be able to reach `https://graph.facebook.com`. Until it is connected, messages are only logged and no customer receives an OTP.
- [x] **Phase 20:** security headers, speed, browsers, backups. Results are in `docs/LAUNCH.md`.
- [ ] **Legal pages:** a lawyer reviews them (`docs/LEGAL-REVIEW.md`).
- [ ] **Commit and push.** The server downloads the code from GitHub, so anything not pushed won't go live.

## Step 2. Put the domain on Cloudflare

1. Sign in at [dash.cloudflare.com](https://dash.cloudflare.com), open **Domains**, select **Onboard a domain**, enter your domain and choose the **Free** plan.
2. Check the DNS records it found. If you already use email on this domain, make sure the MX and TXT records are there.
3. Cloudflare shows two nameservers. At the company where you bought the domain, replace the current nameservers with those two. If DNSSEC is on there, turn it off first.
4. Wait until the domain shows **Active**.

## Step 3. Create the free server

1. Sign up at [oracle.com/cloud/free](https://www.oracle.com/cloud/free/). Choose the **home region** carefully, because free servers can only be created there. Near Pakistan: Dubai, Abu Dhabi, Mumbai, Hyderabad, Jeddah, Riyadh.
2. Go to **Compute → Instances → Create instance**:
   - Image: **Ubuntu 24.04**
   - Shape: **Ampere → VM.Standard.A1.Flex**, **2 OCPU, 4 GB** memory
   - SSH keys: download the private key and keep it safe
3. Copy the public IP address and connect from your PC:

```bash
chmod 600 ~/Downloads/<KEY_FILE>.key
ssh -i ~/Downloads/<KEY_FILE>.key ubuntu@<SERVER_IP>
```

**"Out of host capacity"** means the free servers in that region are temporarily full. Try another availability domain, or try again later.

**Why 4 GB and not 12:** Oracle can take back a free server that looks idle for 7 days, meaning CPU, network and memory use are *all* under 20%. With less memory, the store uses a bigger share of it. This lowers the risk but doesn't remove it, so don't skip the backups in Step 10.

## Step 4. Install the software

Run on the server:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git sqlite3 rclone build-essential
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v    # v22.12 or newer
```

Node 22 matches the version used in development. Its support ends on 2027-04-30, so plan a move to a newer version before then.

## Step 5. Download the code

Make a read-only key so the server can read the GitHub repository:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519 -N ""
cat ~/.ssh/id_ed25519.pub
```

On GitHub, open the repository's **Settings → Deploy keys → Add deploy key** and paste that line. Leave write access off. Then:

```bash
git clone git@github.com:zainulabideenjutt/Ecommerce.git ~/store
mkdir -p ~/store-data
cd ~/store
npm ci
```

Use plain `npm ci`. The build and the job worker need the dev packages too.

## Step 6. Settings file

```bash
cp .env.example .env
chmod 600 .env
openssl rand -base64 32    # run twice: one value for each secret below
nano .env
```

```ini
APP_URL=https://example.com
BETTER_AUTH_URL=https://example.com
BETTER_AUTH_TRUSTED_ORIGINS=
DATA_DIR=/home/ubuntu/store-data
APP_ENCRYPTION_KEY=<FIRST_SECRET>
BETTER_AUTH_SECRET=<SECOND_SECRET>
ADMIN_EMAIL=<YOUR_EMAIL>
ADMIN_PASSWORD=<STRONG_PASSWORD>
ADMIN_NAME=<YOUR_NAME>
SMTP_URL=
MAIL_FROM="Zain Wear <orders@example.com>"
CLIENT_IP_HEADER=cf-connecting-ip
BACKUP_REMOTE=r2:store-backups
```

- Don't add `NODE_ENV`.
- Set `APP_URL` before building. The build writes it into the security headers, so after changing it run `npm run build` again.
- `CLIENT_IP_HEADER` is only safe while the store can be reached through Cloudflare alone, which Step 8 takes care of.
- Save `APP_ENCRYPTION_KEY` in a password manager. Without it, the payment keys saved in the database can't be read, even from a backup.

## Step 7. Database and build

**Recommended: start clean.** This creates the settings, cities, pages and your admin account, with no test orders:

```bash
npm run db:seed
npm run build
```

**Or bring your current data.** This copies everything, including test products, orders and users. Don't copy `store.db` by hand, because recent changes sit in a separate `-wal` file. Run on your PC, in the project folder:

```bash
DATA=.data/sample    # the folder named in DATA_DIR in your PC's .env
sqlite3 "$DATA/store.db" ".backup /tmp/store.db"
scp -i ~/Downloads/<KEY_FILE>.key /tmp/store.db ubuntu@<SERVER_IP>:store-data/
scp -i ~/Downloads/<KEY_FILE>.key -r "$DATA/uploads" ubuntu@<SERVER_IP>:store-data/
```

Then use the **same** `APP_ENCRYPTION_KEY` as your PC's `.env`, and on the server run `npm run db:migrate && npm run build`.

## Step 8. Keep the store running

Create the service:

```bash
sudo tee /etc/systemd/system/store.service > /dev/null <<'EOF'
[Unit]
Description=Zain Wear store
After=network-online.target
Wants=network-online.target

[Service]
User=ubuntu
WorkingDirectory=/home/ubuntu/store
Environment=VINEXT_TRUST_PROXY=1
ExecStart=/usr/bin/node node_modules/vinext/dist/cli.js start --hostname 127.0.0.1 --port 3000
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now store
curl http://127.0.0.1:3000/api/health
```

`127.0.0.1` matters: the store then answers only through the Tunnel, so nobody can go around Cloudflare.

Add the background jobs (emails, unpaid-order cancellation, images). Run `crontab -e` and add:

```cron
* * * * * cd /home/ubuntu/store && flock -n /tmp/store-worker.lock npm run --silent worker 2>&1 | logger -t store-worker
```

Logs: `journalctl -u store -n 50` and `journalctl -t store-worker -n 50`.

## Step 9. Connect the domain

**Create the Tunnel**

1. In Cloudflare, go to **Networking → Tunnels → Create Tunnel** and name it `store`.
2. Choose Linux (Debian) and **arm64**, then run the commands it shows on the server.
3. Wait for the status **Healthy**.

**Publish the store**

1. Open the tunnel, then **Routes → Add route → Published application**.
2. Leave the subdomain empty, select your domain, and set the Service URL to `http://127.0.0.1:3000`.
3. Add a second route the same way with the subdomain `www`.

If it says a DNS record already exists, delete the old A, AAAA or CNAME record for that name and try again. Don't touch MX or TXT records. You don't need to open any port on Oracle.

**Cloudflare settings**

| Setting | Value | Why |
| --- | --- | --- |
| SSL/TLS → **Always Use HTTPS** | On | Every visitor gets HTTPS |
| Rules → Redirect Rules → **Redirect from WWW to root** | On | One address for customers and Google |
| Security → Settings → **Email Address Obfuscation** | **Off** | It's on by default and rewrites emails in the HTML, which can break React pages |
| Security → Settings → **Bot Fight Mode** | **Off** | It can challenge automated requests, such as JazzCash and Easypaisa payment confirmations |

Images need no cache rule: the store already sends the right cache headers, and Cloudflare doesn't cache HTML by default.

## Step 10. Daily backups

1. In Cloudflare, open **R2**, complete the checkout, and create a bucket named `store-backups`.
2. Create an R2 API token with **Object Read & Write** for that bucket only. Note the Access Key ID, the Secret Access Key and your account ID.
3. On the server:

```bash
mkdir -p ~/.config/rclone
nano ~/.config/rclone/rclone.conf
```

```ini
[r2]
type = s3
provider = Cloudflare
access_key_id = <ACCESS_KEY_ID>
secret_access_key = <SECRET_ACCESS_KEY>
endpoint = https://<ACCOUNT_ID>.r2.cloudflarestorage.com
acl = private
no_check_bucket = true
```

4. Make a backup and prove that it can be restored. A backup you have never restored is only a hope:

```bash
chmod 600 ~/.config/rclone/rclone.conf
cd ~/store && npm run backup -- --drill
```

It must end with `[drill] OK`. The command copies the database safely while the store runs, checks it, and sends it with the uploads to `BACKUP_REMOTE`. It keeps 7 days on the server and 30 days in R2.

5. Run `crontab -e` and add a line for 3 am Pakistan time (22:00 UTC, the server's default clock):

```cron
0 22 * * * cd /home/ubuntu/store && npm run --silent backup 2>&1 | logger -t store-backup
```

Check it the next day with `journalctl -t store-backup -n 20`.

**To get the store back from a backup,** use a new, empty folder:

```bash
cd ~/store
rclone copy r2:store-backups/db/store-<DATE>.db.gz /tmp/
npm run backup:restore -- /tmp/store-<DATE>.db.gz ~/store-data-restored
```

Set `DATA_DIR=/home/ubuntu/store-data-restored` in `.env`, then run `sudo systemctl restart store`. Use the same `APP_ENCRYPTION_KEY` as before.

## Step 11. Email

1. Sign up at [resend.com](https://resend.com), add your domain, and add the DNS records it gives you in Cloudflare as **DNS only**.
2. Create an API key and set this in `.env`:

```ini
SMTP_URL=smtps://resend:<API_KEY>@smtp.resend.com:465
```

3. Run `sudo systemctl restart store`.

Cloudflare's own email sending isn't an option here: on its free plan it only sends to addresses you have verified.

## Step 12. Check before you announce it

- [ ] `https://example.com` opens, and `http://` and `www.` both end up there
- [ ] The site also opens on your phone using mobile data
- [ ] Admin sign-in works; then change the admin password
- [ ] A product photo uploaded in admin appears in the store
- [ ] A guest COD order works, and shows up in admin
- [ ] The order email and the password reset email arrive
- [ ] Google sign-in, if used: `https://example.com/api/auth/callback/google` is registered in Google Cloud
- [ ] JazzCash and Easypaisa, if used: live keys are set and one small real payment becomes **Paid**
- [ ] `sudo reboot`, wait two minutes, and the site comes back by itself
- [ ] The restore test in Step 10 passed

The full go-live list is in `docs/LAUNCH.md`.

## Updating the store later

Push to GitHub, then on the server:

```bash
cd ~/store && npm run backup
git pull && npm ci && npm run build && npm run db:migrate
sudo systemctl restart store
```

Do this at a quiet hour, because pages can fail for a short time while it builds and restarts.

## If something breaks

| What you see | Check |
| --- | --- |
| Cloudflare error 1033 | The Tunnel is down: `sudo systemctl status cloudflared` |
| Error 502 | The store is down: `journalctl -u store -n 50` |
| Sign-in or forms are rejected | `APP_URL` and `BETTER_AUTH_URL` must exactly match the address in the browser |
| Emails don't arrive | `journalctl -t store-worker -n 50`, then the Resend dashboard |

## Sources

- Cloudflare: [Tunnel setup](https://developers.cloudflare.com/tunnel/get-started/) · [add a domain](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/) · [visitor IP headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/) · [default caching](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/) · [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [D1 transactions](https://developers.cloudflare.com/d1/sql-api/sql-statements/#transactions) · [R2 pricing](https://developers.cloudflare.com/r2/pricing/) · [rclone with R2](https://developers.cloudflare.com/r2/examples/rclone/) · [www redirect](https://developers.cloudflare.com/rules/url-forwarding/examples/redirect-www-to-root/) · [Email Address Obfuscation](https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/) · [Bot Fight Mode](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/) · [email sending limits](https://developers.cloudflare.com/email-service/platform/pricing/)
- Oracle: [Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) · [Free Tier FAQ](https://www.oracle.com/cloud/free/faq/)
- Resend: [free limits](https://resend.com/docs/knowledge-base/account-quotas-and-limits) · [SMTP settings](https://resend.com/docs/send-with-smtp)
- Node.js: [release schedule](https://github.com/nodejs/Release)
