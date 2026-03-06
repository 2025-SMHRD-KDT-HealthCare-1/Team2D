# Team5D BackEnd

## Environment

Use one of these templates:

- Local: `BackEnd/.env.example`
- Production: `BackEnd/.env.production.example`

Required keys:

```env
PORT=3000
NODE_ENV=development
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_db_password
DB_NAME=team5d
SESSION_SECRET=change-this-secret
SESSION_COOKIE_NAME=team5d.sid
SESSION_MAX_AGE_MS=604800000
CORS_ORIGIN=http://localhost:5173,http://localhost:5174
SOCKET_ORIGINS=http://localhost:5173,http://localhost:5174
AI_SHARED_KEY=change-this-key
```

## Install and Run

```bash
npm install
npm run dev
```

Health check:

```bash
curl http://localhost:3000/api/health
```

## Database

Initialize schema:

```bash
mysql -u <user> -p <database> < sql/schema.sql
```

Optional seed:

```bash
mysql -u <user> -p <database> < sql/seed.sql
```

## Production Notes

- If `NODE_ENV=production`, session cookie is set as `secure=true` (HTTPS required).
- Set real frontend domains in both `CORS_ORIGIN` and `SOCKET_ORIGINS`.
- Keep backend port `3000` private behind Nginx or a load balancer.
