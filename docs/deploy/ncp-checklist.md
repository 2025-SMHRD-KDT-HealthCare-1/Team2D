# NCP Deployment Checklist

## 1) Prepare env files

- Copy `BackEnd/.env.production.example` to `BackEnd/.env` and set real values.
- Copy `guardian/.env.production.example` to `guardian/.env` (or CI env).
- Copy `admin/.env.production.example` to `admin/.env` (or CI env).
- Copy `ai_service/.env.production.example` to `ai_service/.env` if AI runtime is deployed.

## 2) Build frontends

- `npm run build:guardian`
- `npm run build:admin`

Expected output:
- Guardian static files: `guardian/build`
- Admin static files: `admin/build`

## 3) Deploy backend

- Install backend dependencies in `BackEnd`.
- Run backend with a process manager (pm2/systemd) on port `3000`.
- Ensure `NODE_ENV=production`.

## 4) Configure Nginx

- Use `docs/deploy/ncp-nginx.conf` as template.
- Replace:
  - `guardian.example.com`
  - `admin.example.com`
  - certificate paths
  - static root paths
- Enable site and reload Nginx.

## 5) Security groups / firewall

- Expose `80` and `443` publicly.
- Keep backend `3000` private (local/proxy only).
- Allow DB inbound only from backend server.

## 6) Post-deploy checks

- `GET https://guardian.example.com/api/health` returns 200.
- Guardian/Admin login works and session persists.
- Realtime events reach frontend via Socket.IO.
