const ACCESS_ROLES = [
  'Admin',
  'Manager',
  'Executive',
  'Store',
  'Viewer',
];

const SCHEMA_ALLOWED_ROLES = [...ACCESS_ROLES, 'User'];
const VALID_ROLE_SET = new Set(ACCESS_ROLES);

function resolveUserRole(user) {
  if (!user) return 'Executive';
  if (user.role && VALID_ROLE_SET.has(user.role)) {
    return user.role;
  }
  // Legacy compatibility: existing isAdmin=true -> Admin, existing 'User'/unset -> Executive
  return user.isAdmin ? 'Admin' : 'Executive';
}

function isAdminUser(user) {
  if (!user) return false;
  return resolveUserRole(user) === 'Admin';
}

function isViewerUser(user) {
  if (!user) return false;
  return resolveUserRole(user) === 'Viewer';
}

module.exports = {
  ACCESS_ROLES,
  SCHEMA_ALLOWED_ROLES,
  VALID_ROLE_SET,
  resolveUserRole,
  isAdminUser,
  isViewerUser,
};
