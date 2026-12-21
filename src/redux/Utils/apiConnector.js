import axios from "axios";
import { toast } from "react-toastify";
import { checkWritePermission } from "../../utils/roles";

export const axiosInstance = axios.create({});

axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const errData = error?.response?.data;
    const errMsg = String(errData?.message || "").toLowerCase();
    const isTokenFailure =
      status === 401 &&
      (errData?.data === "invalid token" ||
        errData?.data === "invalid user" ||
        errMsg.includes("jwt expired") ||
        errMsg.includes("invalid or expired token"));

    if (isTokenFailure && typeof window !== "undefined" && localStorage.getItem("userinfo")) {
      localStorage.removeItem("userinfo");
      toast.info("Session refreshed. Please sign in again.", { toastId: "session-expired-logout" });
      if (window.location.pathname.toLowerCase() !== "/login") {
        window.location.href = "/Login";
      }
    }
    return Promise.reject(error);
  }
);

function getStoredUser() {
  try {
    const raw = localStorage.getItem("userinfo");
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
}

export const apiConnector = (url, method, bodyData, headers, params) => {
  const normalizedMethod = String(method || "GET").toUpperCase();
  const storedUser = getStoredUser();

  if (normalizedMethod !== "GET" && storedUser) {
    const perm = checkWritePermission(storedUser, normalizedMethod, url);
    if (!perm.allowed) {
      const msg = perm.message || "You do not have permission to perform this action.";
      toast.error(msg, { toastId: "role-write-block" });
      const err = new Error(msg);
      err.response = {
        status: 403,
        data: { success: false, message: msg },
      };
      return Promise.reject(err);
    }
  }

  const mergedHeaders = { ...(headers || {}) };
  if (storedUser?.token && !mergedHeaders.Authorization && !mergedHeaders.authorization) {
    mergedHeaders.Authorization = `Bearer ${storedUser.token}`;
  }

  return axiosInstance({
    method: normalizedMethod,
    withCredentials: true,
    credentials: 'include',
    url: `${url}`,
    data: bodyData ? bodyData : null,
    headers: Object.keys(mergedHeaders).length ? mergedHeaders : null,
    params: params ? params : null,
  });
};
