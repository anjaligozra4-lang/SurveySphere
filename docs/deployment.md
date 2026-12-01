# SurveySphere Deployment & Local Operations Guide

## 1. Prerequisites
- Python 3.12+
- Node.js 20+
- PostgreSQL 18 running on `127.0.0.1:5432`

## 2. Environment Configuration
1. Copy `.env.example` to `backend/.env`.
2. Update `DATABASE_URL` and `SYNC_DATABASE_URL` with your PostgreSQL 18 credentials and create the `surveysphere` database.
3. Generate strong `JWT_SECRET_KEY` and `JWT_REFRESH_SECRET_KEY`.
4. Set `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` for initial CLI admin provisioning.
5. Optionally enable `AI_ENABLED=true` + `AI_API_KEY` and `SMTP_ENABLED=true` + SMTP credentials.

## 3. Database Migration & Initial Admin Provisioning
```powershell
cd backend
.\.venv\Scripts\Activate.ps1
alembic upgrade head
python -m app.cli.provision_admin
```

## 4. Production Build & Serve
```powershell
# Backend
uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 2

# Frontend
cd frontend
npm run build
```
Serve `frontend/dist` behind Nginx or Caddy with `/api` and `/ws` proxied to FastAPI (`127.0.0.1:8000`).
