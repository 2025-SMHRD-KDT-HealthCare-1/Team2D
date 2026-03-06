# Team5D

## Runtime Overview

- Guardian frontend: `guardian` on `http://localhost:5173`
- Admin frontend: `admin` on `http://localhost:5174`
- Backend API + Socket.IO: `BackEnd` on `http://0.0.0.0:3000`
- AI runtime: `ai_service` on `http://127.0.0.1:8001`
- Database: MySQL

`ai_service` is the active Python runtime path. The old `inference` path has been removed.

## Two-Server Deployment

This repository now supports split deployment:

- Public server: nginx + frontend (`docker-compose.public.yml`)
- Private server: mysql + backend + ai (`docker-compose.private.yml`)

Use `PRIVATE_SERVER_IP` in frontend/nginx config where indicated.

## Environment

### Backend

Create `BackEnd/.env` with values like:

```env
PORT=3000
NODE_ENV=development
CORS_ORIGIN=http://localhost:5173,http://localhost:5174
SOCKET_ORIGINS=http://localhost:5173,http://localhost:5174
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_password
DB_NAME=team5d
SESSION_SECRET=change-this-secret
SESSION_COOKIE_NAME=team5d.sid
SESSION_MAX_AGE_MS=604800000
AI_SHARED_KEY=change-this-key
```

### AI Service

Create `ai_service/.env` with values like:

```env
BACKEND_URL=http://backend:3000
AI_SHARED_KEY=change-this-key
DEVICE_ID=1
SUBJECT_ID=1
```

`AI_SHARED_KEY` must match in both `BackEnd/.env` and `ai_service/.env`.

## Database Setup

Initialize MySQL schema:

```bash
mysql -u <user> -p <database> < BackEnd/sql/schema.sql
```

Optional seed data:

```bash
mysql -u <user> -p <database> < BackEnd/sql/seed.sql
```

## Run

### 1. Backend

```bash
cd BackEnd
npm install
npm run dev
```

Health check:

```bash
curl http://localhost:3000/api/health
```

### 2. Guardian Frontend

```bash
npm run dev:guardian
```

### 3. Admin Frontend

```bash
npm run dev:admin
```

### 4. AI Service

```bash
cd ai_service
venv\Scripts\python -m uvicorn app:app --host 127.0.0.1 --port 8001
```

Health check:

```bash
curl http://127.0.0.1:8001/health
```

Start the camera loop through the AI service API:

```bash
curl -X POST http://127.0.0.1:8001/start
```

Stop it:

```bash
curl -X POST http://127.0.0.1:8001/stop
```

## AI Event Flow

1. `ai_service` detects an event and sends it to `POST /api/ai/events`
2. Backend stores the event in `event_log`
3. Backend creates notification records when applicable
4. Backend emits realtime updates through Socket.IO
5. Guardian/Admin clients receive updates through `/socket.io`

## Verification Notes

- Backend health endpoint: `GET /api/health`
- AI service health endpoint: `GET /health`
- AI ingestion endpoint: `POST /api/ai/events`
- Guardian/Admin event acknowledgement: `POST /api/events/:eventId/ack`

## Build/Test

```bash
npm run build:admin
npm run build:guardian
npm run test:guardian
```

## NCP Deployment

1. Prepare production env files:
- `BackEnd/.env.production.example` -> `BackEnd/.env`
- `guardian/.env.production.example` -> `guardian/.env`
- `admin/.env.production.example` -> `admin/.env`
- `ai_service/.env.production.example` -> `ai_service/.env` (if used)

2. Build frontend bundles:

```bash
npm run build:guardian
npm run build:admin
```

3. Deploy static outputs:
- `guardian/build`
- `admin/build`

4. Run backend (`BackEnd`) on private/local port `3000` with `NODE_ENV=production`.

5. Configure Nginx reverse proxy and SSL using:
- `docs/deploy/ncp-nginx.conf`

6. Use full verification checklist:
- `docs/deploy/ncp-checklist.md`

## Compose Deployment Commands

PRIVATE SERVER:

```bash
docker compose -f docker-compose.private.yml up -d --build
```

PUBLIC SERVER:

```bash
docker compose -f docker-compose.public.yml up -d --build
```
