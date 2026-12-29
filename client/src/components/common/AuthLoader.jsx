import { useEffect } from "react";
import { useDispatch } from "react-redux";
import { setUser, logout } from "@/redux/authSlice";
import { getProfile } from "@/apis/authApi";
import { getToken } from "@/lib/tokenStorage";

const AuthLoader = ({ children }) => {
  const dispatch = useDispatch();

  useEffect(() => {
    const initAuth = async () => {
      const token = getToken();

      if (!token) return;

      try {
        const res = await getProfile();
        if (res.role === "CUSTOMER") {
          dispatch(setUser(res)); // 🔥 restore user
        }
      } catch (err) {
        console.log("Auth failed", err);
        dispatch(logout()); // 🔥 cleanup invalid token
      }
    };

    initAuth();
  }, [dispatch]);

  return children;
};

export default AuthLoader;