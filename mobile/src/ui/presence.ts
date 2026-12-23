import type { PresenceHistoryItem } from '../types';

export function presenceReviewDetail(record: Pick<PresenceHistoryItem, 'is_system_user' | 'is_valid_member' | 'review_reason'>) {
  if (record.review_reason === 'VERIFICATION_UNAVAILABLE') return 'Chưa xác minh được MSSV';
  if (record.review_reason === 'ACCOUNT_NOT_FOUND') return 'Chưa tìm thấy tài khoản';
  if (record.is_system_user === false && !record.is_valid_member) return 'Cần xác minh tài khoản';
}

export function presenceEvents(records: PresenceHistoryItem[]) {
  return records.flatMap(record => {
    const key = `${record.room_id}:${record.id}`;
    const events = [{ record, id: key + ':in', timestamp: record.check_in_at, left: false }];
    if (record.check_out_at) {
      events.push({ record, id: key + ':out', timestamp: record.check_out_at, left: true });
    }
    return events;
  }).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
}
