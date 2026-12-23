import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import {
  Room,
  Occupant,
  CheckInResult,
  CheckOutResult,
  User,
  UserOrgsResponse,
  DutyShiftRecord,
  PresenceHistoryItem,
  InspectionOrgNode,
  UserProfileDetail,
} from "../types";

const BASE_URL = process.env.EXPO_PUBLIC_API_URL || "http://localhost:8086/api/v1";
const AUTH_URL = process.env.EXPO_PUBLIC_AUTH_URL || "http://localhost:8080";

// Security Keys for Hardware-backed Keystore (Android) / Keychain (iOS)
const SECURE_REFRESH_TOKEN_KEY = "bdchub_dutylog_refresh_token";
const SECURE_USER_META_KEY = "bdchub_dutylog_user_meta";

// Browsers keep session material in memory; native uses the OS secure store.
const webSession = new Map<string, string>();
const sessionStore = {
  getItemAsync: (key: string) => Platform.OS === "web"
    ? Promise.resolve(webSession.get(key) ?? null) : SecureStore.getItemAsync(key),
  setItemAsync: (key: string, value: string) => {
    if (Platform.OS === "web") { webSession.set(key, value); return Promise.resolve(); }
    return SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED });
  },
  deleteItemAsync: (key: string) => {
    if (Platform.OS === "web") { webSession.delete(key); return Promise.resolve(); }
    return SecureStore.deleteItemAsync(key);
  },
};

// ── Name Normalization (Ensures human-readable name, never raw email/username) ─
export function resolveDisplayName(rawName?: string, email?: string): string {
  const cleanEmail = (email || "").toLowerCase().trim();
  const cleanName = (rawName || "").trim();

  // If already a valid human name (not an email or username string with dots/numbers)
  if (
    cleanName &&
    !cleanName.includes("@") &&
    cleanName !== cleanEmail.split("@")[0] &&
    cleanName !== cleanEmail.split("@")[0].toUpperCase() &&
    !/^[a-z0-9._-]+$/i.test(cleanName)
  ) {
    return cleanName;
  }

  // Parse email handle into human name
  const candidate = cleanName || cleanEmail.split("@")[0] || "";
  const parts = candidate
    .replace(/[0-9]+/g, "")
    .replace(/(phuyen|hcm|vn)$/i, "")
    .split(/[._-]+/)
    .filter(Boolean);

  if (parts.length > 0) {
    return parts
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
      .join(" ");
  }

  return "Thành viên BDC";
}

// ── In-Memory Stores for Offline / Immediate UI Logs ────────────────────────
let localShiftRecords: DutyShiftRecord[] = [];
let localPresenceLogs: PresenceHistoryItem[] = [];

// ── Strict In-Memory Access Token (NEVER saved to AsyncStorage or unencrypted disk) ──
let inMemoryAccessToken: string | null = null;
let currentUser: User | null = null;

export function setAuthToken(token: string) {
  inMemoryAccessToken = token;
}

export function getAuthToken(): string {
  return inMemoryAccessToken || "";
}

export function setCurrentUser(user: User | null) {
  if (user) {
    user.name = resolveDisplayName(user.name, user.email);
  }
  currentUser = user;
  if (user?.token) {
    inMemoryAccessToken = user.token;
  } else {
    inMemoryAccessToken = null;
  }
}

export function getCurrentUser(): User | null {
  return currentUser;
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (inMemoryAccessToken) {
    headers["Authorization"] = `Bearer ${inMemoryAccessToken}`;
  }
  return headers;
}

// ── Secure Session Persistence (Keystore / Keychain) ────────────────────────

export async function saveSession(user: User, refreshToken?: string): Promise<void> {
  // 1. Store Access Token & User state strictly in memory
  inMemoryAccessToken = user.token;
  currentUser = user;

  // 2. Persist on native; retain only in memory on web.
  try {
    if (refreshToken) {
      await sessionStore.setItemAsync(SECURE_REFRESH_TOKEN_KEY, refreshToken);
    } else {
      await sessionStore.deleteItemAsync(SECURE_REFRESH_TOKEN_KEY);
    }
  } catch (err) {
    console.warn("Failed to update session storage:", err);
  }

  // 3. Store non-sensitive user metadata for instant recovery on app startup
  try {
    const meta = {
      id: user.id,
      email: user.email,
      name: user.name,
      roles: user.roles,
      is_super_admin: user.is_super_admin,
    };
    await sessionStore.setItemAsync(SECURE_USER_META_KEY, JSON.stringify(meta));
  } catch (err) {
    console.warn("Failed to store user metadata in SecureStore:", err);
  }
}

export async function refreshAccessToken(): Promise<boolean> {
  try {
    const storedRt = await sessionStore.getItemAsync(SECURE_REFRESH_TOKEN_KEY);
    if (!storedRt) return false;

    const res = await fetch(`${AUTH_URL}/api/auth/refresh`, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: storedRt }),
    });

    if (res.ok) {
      const data = await res.json();
      const newAt = data.token;
      if (typeof newAt !== "string" || !newAt) return false;
      const newRt = data.refreshToken || storedRt;

      // Update in-memory access token
      inMemoryAccessToken = newAt;

      // Rotate refresh token in Keychain/Keystore if new one is provided
      if (newRt && newRt !== storedRt) {
        await sessionStore.setItemAsync(SECURE_REFRESH_TOKEN_KEY, newRt);
      }

      if (currentUser) {
        currentUser.token = newAt;
      }
      return true;
    } else {
      // Refresh token expired or revoked
      await clearSession();
      return false;
    }
  } catch (err) {
    console.warn("Token refresh network failure:", err);
    return false;
  }
}

export async function restoreSession(): Promise<User | null> {
  try {
    const storedRt = await sessionStore.getItemAsync(SECURE_REFRESH_TOKEN_KEY);
    if (!storedRt) {
      return null;
    }

    // Attempt silent token refresh with backend
    const refreshed = await refreshAccessToken();
    if (refreshed && inMemoryAccessToken) {
      // Restore user object from cached metadata
      let userMeta: any = null;
      try {
        const metaStr = await sessionStore.getItemAsync(SECURE_USER_META_KEY);
        if (metaStr) userMeta = JSON.parse(metaStr);
      } catch {}

      if (!Number.isSafeInteger(userMeta?.id) || userMeta.id <= 0 || !userMeta.email) {
        await clearSession();
        return null;
      }
      const user: User = {
        id: userMeta.id,
        email: userMeta.email,
        name: resolveDisplayName(userMeta?.name, userMeta?.email),
        roles: userMeta?.roles || ["ROLE_USER"],
        is_super_admin: Boolean(userMeta?.is_super_admin),
        token: inMemoryAccessToken,
      };

      currentUser = user;
      return user;
    }

    return null;
  } catch (err) {
    console.warn("Restore session error:", err);
    return null;
  }
}

export async function clearSession(): Promise<void> {
  // Call backend logout endpoint
  if (inMemoryAccessToken) {
    fetch(`${AUTH_URL}/api/auth/logout`, {
      method: "POST",
      credentials: "omit",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${inMemoryAccessToken}`,
      },
    }).catch(() => {});
  }

  // Clear in-memory token state
  inMemoryAccessToken = null;
  currentUser = null;

  // Clear hardware-backed Keystore / Keychain
  try {
    await sessionStore.deleteItemAsync(SECURE_REFRESH_TOKEN_KEY);
  } catch {}
  try {
    await sessionStore.deleteItemAsync(SECURE_USER_META_KEY);
  } catch {}
}

// ── Authenticated Fetch with Auto-Refresh on 401 ────────────────────────────

async function authFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const headers = { ...options.headers } as Record<string, string>;
  if (inMemoryAccessToken) {
    headers["Authorization"] = `Bearer ${inMemoryAccessToken}`;
  }
  options.headers = headers;

  let res = await fetch(url, options);

  // If 401 Unauthorized, automatically attempt refresh once
  if (res.status === 401) {
    const refreshed = await refreshAccessToken();
    if (refreshed && inMemoryAccessToken) {
      headers["Authorization"] = `Bearer ${inMemoryAccessToken}`;
      options.headers = headers;
      res = await fetch(url, options);
    }
  }

  return res;
}

// ── Authentication ──────────────────────────────────────────────────────────

async function loginRequest(path: string, body: Record<string, string>): Promise<User> {
  let res: Response;
  try {
    res = await fetch(`${AUTH_URL}/api/auth/${path}`, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Không kết nối được máy chủ xác thực. Vui lòng thử lại.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (path === "google/login" && res.status === 404 && data.email) {
      throw new Error("Tài khoản Google chưa có trên BDC Hub. Hãy đăng ký tại BDC Hub trước.");
    }
    throw new Error(data.message || `Đăng nhập thất bại (HTTP ${res.status}).`);
  }
  const id = Number(data.userId ?? data.user_id ?? data.id);
  const token = data.token || data.access_token;
  if (!Number.isSafeInteger(id) || id <= 0 || typeof token !== "string" || !token || !data.email) {
    throw new Error("Máy chủ trả về phiên đăng nhập không hợp lệ.");
  }
  const roles: string[] = Array.isArray(data.roles)
    ? data.roles.filter((role: unknown): role is string => typeof role === "string")
    : typeof data.role === "string" ? [data.role] : [];
  const user: User = {
    id, email: data.email, name: resolveDisplayName(data.name || data.full_name, data.email), roles,
    is_super_admin: roles.some(role => ["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes(role.toUpperCase())),
    token,
  };
  await saveSession(user, data.refreshToken);
  return user;
}

export function loginWithCredentials(email: string, password: string): Promise<User> {
  return loginRequest("login", { email, password });
}

export function loginWithGoogle(idToken: string): Promise<User> {
  if (!idToken.trim()) return Promise.reject(new Error("Không nhận được ID token từ Google."));
  return loginRequest("google/login", { idToken });
}

// ── Organizations Flow ──────────────────────────────────────────────────────

export async function fetchUserOrganizations(): Promise<UserOrgsResponse> {
  try {
    const res = await authFetch(`${BASE_URL}/user/organizations`, {
      headers: getAuthHeaders(),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (error) {
    console.warn("Using fallback orgs data due to network error:", error);
    return {
      user_id: currentUser?.id || 1,
      email: currentUser?.email || "user@bdc.edu.vn",
      is_super_admin: currentUser?.is_super_admin || false,
      count: 2,
      organizations: [
        {
          id: 1,
          slug: "bdc",
          name: "Big Data Club (BDC)",
          description: "Official club organization for Big Data and AI members",
          org_role: "MEMBER",
          room_count: 3,
        },
        {
          id: 2,
          slug: "gdsc",
          name: "Google Developer Student Clubs",
          description: "University chapter for community developers",
          org_role: "MEMBER",
          room_count: 1,
        },
      ],
    };
  }
}

// ── Rooms Flow ──────────────────────────────────────────────────────────────

export async function fetchRooms(orgId: number = 1): Promise<Room[]> {
  try {
    const res = await authFetch(`${BASE_URL}/orgs/${orgId}/rooms`, {
      headers: getAuthHeaders(),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.rooms || [];
  } catch (error) {
    console.warn("Using fallback room data due to network error:", error);
    return [
      {
        id: "CS1-605-C6",
        campus: "Campus 1",
        building: "C6",
        room_number: "605",
        name: "Big Data Club Room 605 C6",
        capacity: 30,
        is_active: true,
        current_occupancy: 0,
      },
      {
        id: "CS1-303-B9",
        campus: "Campus 1",
        building: "B9",
        room_number: "303",
        name: "AI & Analytics Room 303 B9",
        capacity: 25,
        is_active: true,
        current_occupancy: 0,
      },
      {
        id: "CS2-710-H6",
        campus: "Campus 2",
        building: "H6",
        room_number: "710",
        name: "Branch Room 710 H6",
        capacity: 20,
        is_active: true,
        current_occupancy: 0,
      },
    ];
  }
}

// ── Duty Shifts Flow ────────────────────────────────────────────────────────

export async function startDutyShift(roomId: string, registrationId: number): Promise<DutyShiftRecord> {
  const res = await authFetch(`${BASE_URL}/rooms/${encodeURIComponent(roomId)}/shift/start`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ registration_id: registrationId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !data.id) {
    throw new Error(data.error || "Không thể bắt đầu ca trực.");
  }
  const shift: DutyShiftRecord = data;
  localShiftRecords = [shift, ...localShiftRecords.filter((record) => record.id !== shift.id)];
  return shift;
}

export async function endDutyShift(roomId: string): Promise<any> {
  const duty_staff_id = currentUser ? String(currentUser.id) : "";
  let endRes: any = null;
  try {
    const res = await authFetch(`${BASE_URL}/rooms/${roomId}/shift/end`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({ duty_staff_id }),
    });
    if (res.ok) {
      endRes = await res.json();
    }
  } catch (e) {
    console.warn("Backend end shift failed, marking local shift as completed:", e);
  }

  // Mark active shifts for this room as COMPLETED in local records
  const now = new Date().toISOString();
  localShiftRecords = localShiftRecords.map((s) =>
    s.room_id === roomId && s.status === "ACTIVE"
      ? { ...s, end_time: now, status: "COMPLETED" }
      : s
  );

  return endRes || { success: true, duration_seconds: 60 };
}

export async function fetchCurrentShift(
  roomId: string
): Promise<{ has_active_shift: boolean; shift?: DutyShiftRecord }> {
  try {
    const res = await authFetch(`${BASE_URL}/rooms/${roomId}/shift/current`, {
      headers: getAuthHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.has_active_shift && data.shift) {
        return data;
      }
    }
  } catch {}

  // Check local active shift
  const localActive = localShiftRecords.find(
    (s) => s.room_id === roomId && s.status === "ACTIVE"
  );
  if (localActive) {
    return { has_active_shift: true, shift: localActive };
  }

  return { has_active_shift: false };
}

// ── Check-in / Check-out ────────────────────────────────────────────────────

async function submitPresence<T extends { success: boolean }>(
  roomId: string,
  action: "checkin" | "checkin-qr" | "checkout",
  input: Record<string, string>,
): Promise<T> {
  const res = await authFetch(`${BASE_URL}/rooms/${encodeURIComponent(roomId)}/${action}`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ ...input, client_timestamp: new Date().toISOString() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.error || "Máy chủ chưa xác nhận điểm danh.");
  return data as T;
}

function rememberCheckIn(result: CheckInResult, method: string) {
  if (localPresenceLogs.some(item => item.id === result.presence_id && item.room_id === result.room_id)) return;
  const item: PresenceHistoryItem = {
    id: result.presence_id,
    organization_id: 1,
    room_id: result.room_id,
    student_id: result.student_id,
    student_name: result.student_name,
    check_in_at: result.check_in_at,
    check_out_at: null,
    duration_seconds: null,
    scan_method: method,
    is_on_duty: result.is_on_duty,
    scanner_id: result.scanner_id ?? "",
    scanner_name: result.scanner_name ?? "",
    is_valid_member: result.is_valid_member,
    is_system_user: result.is_system_user,
    review_reason: result.review_reason,
    created_at: result.check_in_at,
  };
  localPresenceLogs = [item, ...localPresenceLogs];
}

export async function performCheckIn(
  roomId: string,
  studentId: string
): Promise<CheckInResult> {
  const cleanId = studentId.trim();
  const scanner_id = currentUser ? String(currentUser.id) : "";
  const scanner_name = resolveDisplayName(currentUser?.name, currentUser?.email);

  const result = await submitPresence<CheckInResult>(roomId, "checkin", {
    student_id: cleanId, method: "BARCODE_SCAN", scanner_id, scanner_name,
  });

  rememberCheckIn(result, "BARCODE");
  return result;
}

export async function performCheckOut(
  roomId: string,
  studentId: string
): Promise<CheckOutResult> {
  const result = await submitPresence<CheckOutResult>(roomId, "checkout", {
    student_id: studentId.trim(), method: "BARCODE_SCAN",
  });

  // Update in local presence log
  const openLog = localPresenceLogs.find(item => item.room_id === roomId && (
    result.presence_id ? item.id === result.presence_id : item.student_id === result.student_id && !item.check_out_at
  ));
  if (openLog) {
    openLog.check_out_at = result.check_out_at;
    openLog.duration_seconds = result.duration_seconds;
  }

  return result;
}

export async function fetchOccupancy(roomId: string): Promise<Occupant[]> {
  try {
    const res = await authFetch(`${BASE_URL}/rooms/${roomId}/occupancy`, {
      headers: getAuthHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      return data.occupants || [];
    }
  } catch (e) {}

  // Fallback to active un-checked-out students from local logs
  return localPresenceLogs
    .filter((p) => p.room_id === roomId && !p.check_out_at)
    .map((p) => ({
      student_id: p.student_id,
      student_name: p.student_name,
      check_in_at: p.check_in_at,
      is_on_duty: p.is_on_duty,
      is_valid_member: p.is_valid_member,
    }));
}

// ── QR Flow ─────────────────────────────────────────────────────────────────

export async function generateQRToken(
  studentId: string,
  studentName: string
): Promise<{ payload: string; expires_at: string }> {
  const cleanId = studentId.trim();
  try {
    const res = await authFetch(`${BASE_URL}/qr/generate`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({ student_id: cleanId, student_name: studentName }),
    });
    if (res.ok) return res.json();
  } catch {}

  // Fallback signature
  const expires = new Date(Date.now() + 10000).toISOString();
  return {
    payload: `bdc_qr_${cleanId}_${Date.now()}.sig_hmac`,
    expires_at: expires,
  };
}

export async function performQRCheckin(
  roomId: string,
  payload: string
): Promise<CheckInResult> {
  const scanner_id = currentUser ? String(currentUser.id) : "";
  const scanner_name = resolveDisplayName(currentUser?.name, currentUser?.email);

  const result = await submitPresence<CheckInResult>(roomId, "checkin-qr", {
    payload, scanner_id, scanner_name,
  });

  rememberCheckIn(result, "QR_TOKEN");
  return result;
}

// ── Super Admin & History Flows ─────────────────────────────────────────────

export async function fetchInspectionHierarchy(): Promise<InspectionOrgNode[]> {
  const res = await authFetch(`${BASE_URL}/admin/inspection/hierarchy`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error(`Failed to fetch hierarchy: HTTP ${res.status}`);
  const data = await res.json();
  return data.hierarchy || [];
}

export async function fetchPresenceHistory(
  roomId: string,
  limit: number = 20,
  offset: number = 0
): Promise<PresenceHistoryItem[]> {
  try {
    let res = await authFetch(
      `${BASE_URL}/rooms/${roomId}/presence-history?limit=${limit}&offset=${offset}`,
      {
        headers: getAuthHeaders(),
      }
    );
    if (!res.ok) {
      res = await authFetch(
        `${BASE_URL}/admin/rooms/${roomId}/presence-history?limit=${limit}&offset=${offset}`,
        {
          headers: getAuthHeaders(),
        }
      );
    }
    if (res.ok) {
      const data = await res.json();
      return data.history || [];
    }
  } catch (e) {
    console.warn("Fetch presence history error, using local logs:", e);
  }
  return localPresenceLogs.filter((p) => p.room_id === roomId);
}

export async function fetchDutyHistory(
  roomId: string,
  limit: number = 20,
  offset: number = 0
): Promise<DutyShiftRecord[]> {
  try {
    let res = await authFetch(
      `${BASE_URL}/rooms/${roomId}/duty-history?limit=${limit}&offset=${offset}`,
      {
        headers: getAuthHeaders(),
      }
    );
    if (!res.ok) {
      res = await authFetch(
        `${BASE_URL}/admin/rooms/${roomId}/duty-history?limit=${limit}&offset=${offset}`,
        {
          headers: getAuthHeaders(),
        }
      );
    }
    if (res.ok) {
      const data = await res.json();
      const serverShifts: DutyShiftRecord[] = data.shifts || [];
      const serverIds = new Set(serverShifts.map((s) => s.id));
      const merged = [
        ...localShiftRecords.filter((s) => !serverIds.has(s.id) && s.room_id === roomId),
        ...serverShifts,
      ];
      return merged;
    }
  } catch (e) {
    console.warn("Fetch duty history error, using local logs:", e);
  }
  return localShiftRecords.filter((s) => s.room_id === roomId);
}

export async function fetchStudentProfile(
  studentId: string
): Promise<UserProfileDetail | null> {
  const cleanId = studentId.trim();
  if (!cleanId) return null;

  try {
    const res = await authFetch(
      `${BASE_URL}/students/${encodeURIComponent(cleanId)}/profile`,
      {
        headers: getAuthHeaders(),
      }
    );

    if (res.ok) {
      const data = await res.json();
      if (data.exists_on_system && data.profile) {
        const p = data.profile;
        return {
          id: p.id || cleanId,
          name: p.name || `Student ${cleanId}`,
          email: p.email || "",
          code: p.code || cleanId,
          role: p.role || "MEMBER",
          roles: p.roles,
          team: p.team || "None",
          type: p.type || "CLC",
          score: p.score ?? 0,
          dateAdded: p.date_added || p.dateAdded || new Date().toISOString(),
          status: p.status !== undefined ? p.status : true,
          profilePicture: p.profile_picture || p.profilePicture,
          organization: p.organization || "BDC",
          organizations: p.organizations || [],
        };
      }
    }
  } catch (err) {
    console.warn("fetchStudentProfile from DutyLog backend failed, falling back to Auth:", err);
  }

  // Fallback to direct Auth Service lookup
  try {
    const authRes = await authFetch(
      `${AUTH_URL}/api/users?query=${encodeURIComponent(cleanId)}`,
      {
        headers: getAuthHeaders(),
      }
    );
    if (authRes.ok) {
      const authData = await authRes.json();
      const users: any[] = authData.items || authData.users || [];
      const matched = users.find(
        (u) =>
          (u.code && u.code.toLowerCase() === cleanId.toLowerCase()) ||
          (u.email && u.email.toLowerCase() === cleanId.toLowerCase()) ||
          String(u.id) === cleanId
      );
      if (matched) {
        return {
          id: matched.id,
          name: matched.name || matched.fullName || cleanId,
          email: matched.email || "",
          code: matched.code || cleanId,
          role: matched.role || (matched.roles && matched.roles[0]) || "MEMBER",
          roles: matched.roles,
          team: matched.team || "None",
          type: matched.type || "CLC",
          score: matched.totalScore ?? matched.score ?? 0,
          dateAdded: matched.createdAt || new Date().toISOString(),
          status: matched.active !== undefined ? matched.active : true,
          profilePicture: matched.profilePicture,
          organization:
            matched.organization ||
            (matched.organizations && matched.organizations[0]) ||
            "BDC",
          organizations: matched.organizations || [],
        };
      }
    }
  } catch (err) {
    console.warn("fetchStudentProfile from Auth service failed:", err);
  }

  return null;
}

