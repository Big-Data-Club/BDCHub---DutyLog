import {
  Occupant,
  PresenceHistoryItem,
  DutyShiftRecord,
  CheckInResult,
  CheckOutResult,
} from "../types";

export interface RoomCacheData {
  occupants: Occupant[];
  presenceHistory: PresenceHistoryItem[];
  dutyHistory: DutyShiftRecord[];
  activeShift: DutyShiftRecord | null;
  historyOffset: number;
  hasMoreHistory: boolean;
  initialized: boolean;
}

const memoryStore: Record<string, RoomCacheData> = {};

type Listener = (roomId: string, data: RoomCacheData) => void;
const listeners = new Set<Listener>();

export function subscribeToStationStore(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(roomId: string) {
  const data = memoryStore[roomId];
  if (data) {
    listeners.forEach((fn) => {
      try {
        fn(roomId, data);
      } catch (err) {
        console.warn("Error in stationStore listener:", err);
      }
    });
  }
}

export function getStationCache(roomId: string): RoomCacheData {
  if (!memoryStore[roomId]) {
    memoryStore[roomId] = {
      occupants: [],
      presenceHistory: [],
      dutyHistory: [],
      activeShift: null,
      historyOffset: 0,
      hasMoreHistory: true,
      initialized: false,
    };
  }
  return memoryStore[roomId];
}

export function updateStationCache(
  roomId: string,
  updater: (prev: RoomCacheData) => Partial<RoomCacheData>
): RoomCacheData {
  const current = getStationCache(roomId);
  const updates = updater(current);
  const next: RoomCacheData = {
    ...current,
    ...updates,
  };
  memoryStore[roomId] = next;
  notify(roomId);
  return next;
}

export function recordCheckIn(roomId: string, result: CheckInResult) {
  updateStationCache(roomId, prev => {
    if (prev.presenceHistory.some(item => item.id === result.presence_id)) return {};
    const occupant: Occupant = {
      student_id: result.student_id,
      student_name: result.student_name,
      check_in_at: result.check_in_at,
      is_on_duty: result.is_on_duty,
      is_valid_member: result.is_valid_member,
      is_system_user: result.is_system_user,
    };
    const item: PresenceHistoryItem = {
      ...occupant,
      id: result.presence_id,
      organization_id: 0,
      room_id: roomId,
      check_out_at: null,
      duration_seconds: null,
      scan_method: "SCAN",
      scanner_id: result.scanner_id ?? "",
      scanner_name: result.scanner_name ?? "Trực ban",
      is_valid_member: result.is_valid_member,
      review_reason: result.review_reason,
      created_at: result.check_in_at,
    };
    return {
      occupants: [occupant, ...prev.occupants.filter(o => o.student_id !== result.student_id)],
      presenceHistory: [item, ...prev.presenceHistory],
    };
  });
}

export function recordCheckOut(roomId: string, result: CheckOutResult) {
  updateStationCache(roomId, prev => {
    const existing = prev.presenceHistory.find(item =>
      result.presence_id ? item.id === result.presence_id : item.student_id === result.student_id && !item.check_out_at
    );
    return {
      occupants: prev.occupants.filter(o => o.student_id !== result.student_id),
      presenceHistory: prev.presenceHistory.map(item => item === existing
        ? { ...item, check_out_at: result.check_out_at, duration_seconds: result.duration_seconds }
        : item),
    };
  });
}
