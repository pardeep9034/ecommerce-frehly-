export const ROLES = {
  SUPER_ADMIN: "SUPER_ADMIN",
  ADMIN: "ADMIN",
  OPS_STAFF: "OPS_STAFF",
  CUSTOMER: "CUSTOMER",
};

// Roles that may hold a cart; a rider or support token gets a 401.
export const CART_ROLES = [ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.OPS_STAFF, ROLES.CUSTOMER];
