# Private DB Deployment (Public App + Private DB)

## Goal

- Public server: frontend + backend + ai only
- Private server: mysql only
- DB must not be directly accessible by general users

## 1) Private DB server

1. Copy `.env.db.example` to `.env.db` and set secrets.
2. Run:

```bash
docker compose --env-file .env.db -f docker-compose.db.yml up -d --build
```

## 2) Public app server

1. Copy `.env.app.example` to `.env.app`.
2. Set `DB_HOST` to private DB server private IP (or VPC internal DNS).
3. Run:

```bash
docker compose --env-file .env.app -f docker-compose.app.yml up -d --build
```

## 3) Required network/security settings

- DB server should not have a public IP, if possible.
- If public IP exists, block `3306` from `0.0.0.0/0`.
- Allow DB port `3306` inbound only from public app server private IP.
- Public app server should expose only `80` (and optionally `443`).

## 4) Access paths

- `http://<PUBLIC_SERVER_IP>/` -> Admin
- `http://<PUBLIC_SERVER_IP>/guardian/` -> Guardian
- `http://<PUBLIC_SERVER_IP>/api/*` -> Backend proxy
- `http://<PUBLIC_SERVER_IP>:8000/health` -> AI health (only if separately exposed)
