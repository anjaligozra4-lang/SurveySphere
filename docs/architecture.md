# SurveySphere System Architecture

## Overview
SurveySphere uses a modular monolith FastAPI backend paired with a React + TypeScript PWA frontend, backed by PostgreSQL 18 and Alembic migrations.

```mermaid
flowchart TB
    Client["React + TypeScript + Vite PWA\n(IndexedDB Offline Queue, Leaflet OSM, Recharts)"]
    API["FastAPI REST API (/api/v1/*) + RBAC"]
    WS["WebSocket Hub (/ws/tracking)"]
    Services["Domain Services\n(Auth, Users, Teams, Surveys, Tasks, Tracking, Quality, Notifications)"]
    AI["Configurable LLM Adapter\n(Smart Questions, EN/HI/PA Translation, Grounded Insights)"]
    Analytics["Analytics & Export Engine\n(PostgreSQL Aggregations, CSV, OpenPyXL, ReportLab PDF)"]
    DB[("PostgreSQL 18 (Port 5432)")]

    Client <-->|"HTTPS JSON + JWT"| API
    Client <-->|"WSS Live GPS"| WS
    API --> Services
    WS --> Services
    Services --> AI
    Services --> Analytics
    Services --> DB
```

## Security Controls
- Argon2id password hashing (`argon2-cffi`)
- Short-lived JWT access tokens + rotating refresh tokens with reuse-family revocation
- Sliding-window rate limiting on login & password reset endpoints
- Backend RBAC enforcement + team/task/survey ownership scoping on every protected route
- Immutable published `SurveyVersion` snapshots and full audit logging
