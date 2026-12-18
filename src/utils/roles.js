const ALL_DASHBOARD_VIEW_KEYS = [
  'Month:Filling',
  'Month:Kitchen',
  'Month:Dispatch',
  'Costing',
  'Production-Goal',
  'Monthly-Data',
  'Product-Data',
  'Container-List',
  'Graph',
  'Day-Night',
  'Container-Analytics',
  'Pouch',
  'Pouch-Match',
  'ProductData',
  'FG-Stock',
  'Filling-List',
  'Raw-Materials',
  'Recipe-Master',
  'Purchase-Planner',
  'Slip-Issue',
  'Kitchen-Variance',
];

export const ACCESS_ROLES = [
  {
    value: 'Admin',
    label: 'Admin',
    description: 'Full access across all modules, settings, and user role management.',
    badgeClass: 'bg-primary/15 text-primary border-primary/35',
    fullAccess: true,
    readOnly: false,
    canManageUsers: true,
    canManageMaster: true,
    canSwitchYear: true,
  },
  {
    value: 'Manager',
    label: 'Manager',
    description: 'Full operational access across all modules except changing user roles.',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/35',
    fullAccess: true,
    readOnly: false,
    canManageUsers: false,
    canManageMaster: true,
    canSwitchYear: true,
  },
  {
    value: 'Executive',
    label: 'Executive',
    description: 'View all data, enter Filling/Kitchen/Dispatch/Goals/Exports (except GRN), and manage containers.',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
    fullAccess: false,
    readOnly: false,
    canManageUsers: false,
    canManageMaster: false,
    canSwitchYear: false,
    allowedKeys: [
      ...ALL_DASHBOARD_VIEW_KEYS,
      'Create-Data-Filling',
      'Create-Data-Kitchen',
      'Create-Data-Dispatch',
      'Production',
      'Create-Exports',
    ],
  },
  {
    value: 'Store',
    label: 'Store',
    description: 'View data and create/edit Live Stock Ledger, Slip Issue, Kitchen Variance, Pouch Stock & GRN.',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    fullAccess: false,
    readOnly: false,
    canManageUsers: false,
    canManageMaster: false,
    canSwitchYear: false,
    allowedKeys: [
      ...ALL_DASHBOARD_VIEW_KEYS,
      'Goods-Receipt',
    ],
  },
  {
    value: 'Viewer',
    label: 'Viewer',
    description: 'Read-only access: can only view data, cannot create, edit, alter, or delete anything.',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
    fullAccess: false,
    readOnly: true,
    canManageUsers: false,
    canManageMaster: false,
    canSwitchYear: false,
    allowedKeys: [...ALL_DASHBOARD_VIEW_KEYS],
  },
];

export const ROLE_MAP = ACCESS_ROLES.reduce((acc, item) => {
  acc[item.value] = item;
  return acc;
}, {});

export function getUserRole(user) {
  if (!user) return 'Executive';
  if (user.role && ROLE_MAP[user.role]) {
    return user.role;
  }
  return user.isAdmin ? 'Admin' : 'Executive';
}

export function getRoleMeta(roleOrUser) {
  const roleName = typeof roleOrUser === 'string' ? roleOrUser : getUserRole(roleOrUser);
  return ROLE_MAP[roleName] || ROLE_MAP.Executive;
}

export function isAdminUser(user) {
  if (!user) return false;
  return getUserRole(user) === 'Admin';
}

export function isViewerUser(user) {
  if (!user) return false;
  return getUserRole(user) === 'Viewer';
}

export function canSwitchYear(user) {
  return Boolean(getRoleMeta(user).canSwitchYear);
}

export function canAccessModule(user, path, section) {
  const meta = getRoleMeta(user);
  if (meta.fullAccess) return true;
  const key = path === 'Month' && section ? `${path}:${section}` : path;
  return Array.isArray(meta.allowedKeys) ? meta.allowedKeys.includes(key) : true;
}

export function canManageMasterData(user) {
  return Boolean(getRoleMeta(user).canManageMaster);
}

// Endpoints that use POST/PUT strictly for auth or read-only queries
const READ_OR_AUTH_NON_GET_PATTERNS = [
  /\/api\/users\/(login|googleLogin|signup|logout|otpEntry|otpLogin|verifyOtp)(\?|$)/i,
  /\/api\/ai\/chat(\?|$)/i,
  /\/api\/data\/(pouch-match|List|DvN|KvF|Product)(\?|$)/i,
  /\/api\/dispatch\/(dispatchDateReport|packDateReport)(\?|$)/i,
  /\/api\/export\/read(\?|$)/i,
  /\/api\/inventory\/Report(\?|$)/i,
];

// Allowed write endpoints for Executive role
const EXECUTIVE_ALLOWED_WRITE_PATTERNS = [
  /\/api\/data\//i,
  /\/api\/dispatch\//i,
  /\/api\/goal(\/|\?|$)/i,
  /\/api\/export\//i,
  /\/api\/inventory(\/|\?|$)/i,
  /\/api\/users\/profile\//i,
  /\/api\/uploads(\/|\?|$)/i,
];

// Allowed write endpoints for Store role (Live Stock Ledger, Slip Issue, Kitchen Variance, Pouch Stock & GRN)
const STORE_ALLOWED_WRITE_PATTERNS = [
  /\/api\/inventory-mrp\/raw-materials(\/|\?|$)/i,
  /\/api\/inventory-mrp\/ledger(\/|\?|$)/i,
  /\/api\/inventory-mrp\/stock\/import-opening(\?|$)/i,
  /\/api\/inventory-mrp\/grn(\/|\?|$)/i,
  /\/api\/inventory-mrp\/material-issues(\/|\?|$)/i,
  /\/api\/inventory-mrp\/slips\//i,
  /\/api\/inventory-mrp\/recipes\//i,
  /\/api\/inventory-mrp\/kitchen-variance(\/|\?|$)/i,
  /\/api\/product\/(updatePouch|pouch-config|universal-pouch|update)(\/|\?|$)/i,
  /\/api\/users\/profile\//i,
  /\/api\/uploads(\/|\?|$)/i,
];

export function checkWritePermission(user, method, url) {
  const m = String(method || 'GET').toUpperCase();
  if (m === 'GET') return { allowed: true };
  const urlStr = String(url || '');
  if (READ_OR_AUTH_NON_GET_PATTERNS.some((rx) => rx.test(urlStr))) {
    return { allowed: true };
  }

  const role = getUserRole(user);

  if (role === 'Admin') return { allowed: true };

  if (role === 'Manager') {
    // Manager can do everything except edit/delete user roles
    if (/\/api\/users\/[a-f0-9]{24}(\?|$)/i.test(urlStr) && (m === 'PUT' || m === 'DELETE')) {
      return { allowed: false, message: 'Only Admin can modify or delete users.' };
    }
    return { allowed: true };
  }

  if (role === 'Viewer') {
    return {
      allowed: false,
      message: 'Viewer access is read-only. You cannot create, edit, or delete data.',
    };
  }

  if (role === 'Executive') {
    // Block app-year switch for Executive
    if (/\/api\/data\/app-year(\?|$)/i.test(urlStr)) {
      return { allowed: false, message: 'Executive role cannot change the global ERP year.' };
    }
    const ok = EXECUTIVE_ALLOWED_WRITE_PATTERNS.some((rx) => rx.test(urlStr));
    return ok
      ? { allowed: true }
      : { allowed: false, message: 'Executive role does not have edit access for this section.' };
  }

  if (role === 'Store') {
    const ok = STORE_ALLOWED_WRITE_PATTERNS.some((rx) => rx.test(urlStr));
    return ok
      ? { allowed: true }
      : { allowed: false, message: 'Store role can only modify Live Stock Ledger, Slip Issue, Kitchen Variance, Pouch Stock, and GRN.' };
  }

  return { allowed: true };
}
