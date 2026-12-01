import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { roleHomePath, useAuth } from '@/context/AuthContext';
import type { UserRole } from '@/types/auth';

export function ProtectedRoute({ allowedRoles }: { allowedRoles?: UserRole[] }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F2F0E9] dark:bg-[#0B3048] flex items-center justify-center">
        <div className="flex items-center gap-3 text-[#0B3048] dark:text-[#F2F0E9]">
          <span className="h-3 w-3 rounded-full bg-[#B9F12F] animate-pulse" />
          <span className="text-sm font-medium">Loading workspace...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={roleHomePath(user.role)} replace />;
  }

  return <Outlet />;
}
