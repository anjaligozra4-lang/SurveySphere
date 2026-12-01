"""Secure CLI command to seed RBAC roles/permissions and provision an initial Admin."""
import asyncio
import getpass
import sys

from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.core.permissions import ROLE_ADMIN, ROLE_FIELD_WORKER, ROLE_SUPERVISOR
from app.core.security import hash_password
from app.models.rbac import Permission, Role, RolePermission
from app.models.user import User

DEFAULT_ROLES = {
    ROLE_ADMIN: "Organization-wide system administrator",
    ROLE_SUPERVISOR: "Team and regional survey operations supervisor",
    ROLE_FIELD_WORKER: "Field data collector",
}

DEFAULT_PERMISSIONS = [
    ("users.manage", "Create, update, deactivate, and reset user accounts"),
    ("teams.manage", "Create teams and assign supervisors/workers"),
    ("surveys.manage", "Create, edit, publish, and archive surveys"),
    ("surveys.draft", "Create and edit draft surveys when permitted"),
    ("tasks.manage", "Create, assign, reassign, and cancel field tasks"),
    ("tasks.execute", "Accept, start, and complete assigned field tasks"),
    ("responses.review", "Approve, reject, and request corrections on responses"),
    ("tracking.monitor", "Monitor live worker locations and history"),
    ("tracking.share", "Share consent-based live work location"),
    ("analytics.view", "View analytics dashboards and export reports"),
    ("audit.view", "View system audit logs and configure system settings"),
]

ROLE_PERMISSION_MAP = {
    ROLE_ADMIN: [code for code, _ in DEFAULT_PERMISSIONS],
    ROLE_SUPERVISOR: [
        "teams.manage",
        "tasks.manage",
        "responses.review",
        "tracking.monitor",
        "analytics.view",
    ],
    ROLE_FIELD_WORKER: ["tasks.execute", "tracking.share"],
}


async def seed_rbac_and_admin() -> None:
    settings = get_settings()
    async with AsyncSessionLocal() as db:
        role_map: dict[str, Role] = {}
        for role_name, desc in DEFAULT_ROLES.items():
            role = await db.scalar(select(Role).where(Role.name == role_name))
            if role is None:
                role = Role(name=role_name, description=desc)
                db.add(role)
                await db.flush()
            role_map[role_name] = role

        perm_map: dict[str, Permission] = {}
        for code, desc in DEFAULT_PERMISSIONS:
            perm = await db.scalar(select(Permission).where(Permission.code == code))
            if perm is None:
                perm = Permission(code=code, description=desc)
                db.add(perm)
                await db.flush()
            perm_map[code] = perm

        for role_name, codes in ROLE_PERMISSION_MAP.items():
            role = role_map[role_name]
            for code in codes:
                perm = perm_map[code]
                exists = await db.scalar(
                    select(RolePermission).where(
                        RolePermission.role_id == role.id,
                        RolePermission.permission_id == perm.id,
                    )
                )
                if exists is None:
                    db.add(RolePermission(role_id=role.id, permission_id=perm.id))

        admin_email = settings.INITIAL_ADMIN_EMAIL.strip().lower()
        existing_admin = await db.scalar(select(User).where(User.email == admin_email))
        if existing_admin is None:
            password = settings.INITIAL_ADMIN_PASSWORD
            if not password or password.startswith("CHANGE_ME"):
                if sys.stdin.isatty():
                    password = getpass.getpass(f"Enter initial password for {admin_email}: ")
                else:
                    print(
                        "INITIAL_ADMIN_PASSWORD is not configured in backend/.env; skipping Admin creation.",
                        file=sys.stderr,
                    )
                    await db.commit()
                    return
            admin_user = User(
                role_id=role_map[ROLE_ADMIN].id,
                email=admin_email,
                password_hash=hash_password(password),
                full_name=settings.INITIAL_ADMIN_NAME,
                is_active=True,
                can_create_survey_drafts=True,
            )
            db.add(admin_user)
            print(f"Provisioned initial Admin account: {admin_email}")
        else:
            print(f"Admin account already exists: {admin_email}")

        await db.commit()


if __name__ == "__main__":
    asyncio.run(seed_rbac_and_admin())
