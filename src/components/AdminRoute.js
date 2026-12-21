import React, { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import { getUserRole } from '../utils/roles';

const ROLE_BLOCKED_PATH_PREFIXES = {
  Manager: [
    '/admin/Financial-Dashboard',
  ],
  Viewer: [
    '/admin/Create-Data-Filling',
    '/admin/Create-Data-Kitchen',
    '/admin/Create-Data-Dispatch',
    '/admin/Production',
    '/admin/Create-Exports',
    '/admin/Goods-Receipt',
    '/admin/updateProfile',
    '/admin/BuyerList',
    '/admin/ProductList',
    '/admin/Financial-Dashboard',
  ],
  Executive: [
    '/admin/Goods-Receipt',
    '/admin/BuyerList',
    '/admin/ProductList',
    '/admin/Financial-Dashboard',
  ],
  Store: [
    '/admin/Create-Data-Filling',
    '/admin/Create-Data-Kitchen',
    '/admin/Create-Data-Dispatch',
    '/admin/Production',
    '/admin/Create-Exports',
    '/admin/BuyerList',
    '/admin/ProductList',
    '/admin/Financial-Dashboard',
  ],
};

const AdminRoute = () => {
  const { userinfo } = useSelector((state) => state.auth);
  const location = useLocation();

  const role = userinfo ? getUserRole(userinfo) : null;
  const blockedPrefixes = (role && ROLE_BLOCKED_PATH_PREFIXES[role]) || [];
  const isBlocked =
    Boolean(userinfo) &&
    blockedPrefixes.some((prefix) =>
      location.pathname.toLowerCase().startsWith(prefix.toLowerCase())
    );

  useEffect(() => {
    if (isBlocked) {
      toast.error(`${role} role does not have access to this page.`, {
        toastId: 'role-route-block',
      });
    }
  }, [isBlocked, role]);

  if (!userinfo) {
    return <Navigate to="/login" replace />;
  }

  if (isBlocked) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
};

export default AdminRoute;
