import api from "./axiosInstance";
import { clearToken } from "@/lib/tokenStorage";

export const login = async (credentials) => {
  try {
    const response = await api.post("/auth/login", credentials);
    return response.data;
  }
    catch (error) {
    console.error("Login error:", error);
    throw error;
  }
};
export const loginWithPassword = async (credentials) => {
  try {
    const response = await api.post("/auth/login/password", credentials);
    return response.data;
  }
    catch (error) {
    console.error("Login error:", error);
    throw error;
  }
};
export const signup = async (userInfo) => {
  try {
    const response = await api.post("/auth/signup", userInfo);
    return response.data;
  } catch (error) {
    console.error("Signup error:", error);
    throw error;
  }
};

export const verifyOtp = async (otpInfo) => {
  try {
    const response = await api.post("/auth/signup/verify", otpInfo);
    return response.data;
  } catch (error) {
    console.error("OTP verification error:", error);
    throw error;
  }
};
export const registerUser = async (userData) => {
  try {
    const response = await api.post("/auth/register", userData);
    return response.data;
  }
    catch (error) {
    console.error("Registration error:", error);
    throw error;
  }
};
export const getProfile = async () => {
  try {
    const response = await api.get("/auth/profile");
    return response.data.data;
  } catch (error) {
    console.error("Profile retrieval error:", error);
    throw error;
  }
};

// Own name / email / mobile. A new mobile also needs `otp` from requestPhoneChangeOtp. Answers the fresh profile.
export const updateProfile = async (changes) => (await api.put("/auth/profile", changes)).data.data;

// Sends a code to the NEW mobile number. In development the code comes back as data.otp.
export const requestPhoneChangeOtp = async (phone) => (await api.post("/auth/profile/phone/otp", { phone })).data;

// Keeps this device signed in and signs out the others. Answers { message, data: { signed_out_sessions } }.
export const changePassword = async (current_password, new_password) =>
  (await api.put("/auth/password", { current_password, new_password })).data;
export const logoutOtherDevices = async () => (await api.post("/auth/logout/others")).data;

export const resendOtp = async (phone,type) => {
  try {
    const response = await api.post("/auth/otp/resend", { phone,type });
    return response.data;
  } catch (error) {
    console.error("Resend OTP error:", error);
    throw error;
  }
};
export const forgotPassword = async (phone) => {
  try {
    const response = await api.post("/auth/forgot-password",{ phone });
    return response.data;
  } catch (error) {
    console.error("Forgot password error:", error);
    throw error;
  }
};
// Revokes the refresh session behind the cookie. Callers clear the local token themselves.
export const logout = async () => {
  const response = await api.post("/auth/logout");
  return response.data;
};
// The customer's Log out: ends the server session too (its refresh cookie would otherwise sign the next person on this
// device back in), then reloads so the cached profile, orders and addresses go with it.
export const logoutAndReload = async (to = "/") => {
  await logout().catch(() => {});
  clearToken();
  window.location.replace(to);
};
export const resetPassword= async (resetData) => {
  try {
    const response = await api.post("/auth/reset-password", resetData);
    return response.data;
  } catch (error) {
    console.error("Reset password error:", error);
    throw error;
  }
};


