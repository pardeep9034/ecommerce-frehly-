// Each app area keeps its own sign-in, so a customer, a super admin, store staff and a partner can all be signed in
// in one browser. The area comes from the URL; the storefront keeps the old "token" key. The server names the
// refresh cookie after the same area (x-auth-area header, axiosInstance.js).
export const authArea = (pathname = window.location.pathname) =>
  pathname.match(/^\/(admin|store|partner)(\/|$)/)?.[1] || "customer";

const key = () => (authArea() === "customer" ? "token" : `token_${authArea()}`);

// "Remember me": localStorage survives closing the browser, sessionStorage
// clears with it. Always check localStorage first so existing storefront
// logins (which never pass remember=false) keep working unchanged.
export const getToken = () => localStorage.getItem(key()) || sessionStorage.getItem(key());

export const isRemembered = () => Boolean(localStorage.getItem(key()));

export const setToken = (token, remember = true) => {
  if (remember) {
    localStorage.setItem(key(), token);
    sessionStorage.removeItem(key());
  } else {
    sessionStorage.setItem(key(), token);
    localStorage.removeItem(key());
  }
};

export const clearToken = () => {
  localStorage.removeItem(key());
  sessionStorage.removeItem(key());
};

// The claims of a JWT ({ user_id, role, warehouse_id, ... }), or null. Reads the payload only; the services are
// what verify the signature.
export const getTokenClaims = (token) => {
  if (!token) return null;
  try {
    return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return null;
  }
};

// The role claim of a JWT, or null.
export const getTokenRole = (token) => getTokenClaims(token)?.role || null;
