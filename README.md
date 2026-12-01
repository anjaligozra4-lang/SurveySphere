# SurveySphere — Intelligent Survey Management & Field Workforce Tracking System

SurveySphere is a production-oriented platform for creating dynamic surveys, managing field teams and tasks, collecting responses online and offline, monitoring consent-based live field locations with geofencing, verifying response quality, and generating analytical reports.

## Tech Stack
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Lucide React, React Router, TanStack Query, React Hook Form, Recharts, Leaflet (OpenStreetMap), Framer Motion, IndexedDB (PWA offline sync)
- **Backend:** Python 3.12, FastAPI, SQLAlchemy 2.0 (Async), PostgreSQL 18, Alembic, Pydantic v2, JWT (access + rotating refresh), Argon2id, WebSockets
- **AI & Data:** Configurable LLM provider adapter, Pandas, NumPy, Scikit-learn, OpenPyXL, python-docx, PyMuPDF, ReportLab

## Quick Local Setup

### 1. Environment Variables
Copy `.env.example` to `backend/.env` and update your local PostgreSQL 18 credentials (port `5432`) and secrets:
```powershell
Copy-Item .env.example backend\.env
```
Create the `surveysphere` database in PostgreSQL 18 if it does not exist yet.

### 2. Backend Setup
```powershell
cd backend
.\.venv\Scripts\Activate.ps1
alembic upgrade head
python -m app.cli.provision_admin
uvicorn app.main:app --reload --port 8000
```

### 3. Frontend Setup
```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` (API docs at `http://localhost:8000/docs`).
