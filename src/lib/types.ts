// أنواع صفوف قاعدة البيانات (انظر supabase/migrations/20261128000200_tables.sql)

export type UserStatus = 'unverified' | 'pending' | 'verified' | 'rejected' | 'banned';
export type Currency = 'RUB' | 'UM';
export type OfferStatus = 'open' | 'locked' | 'completed' | 'cancelled';
export type TradeStatus = 'active' | 'completed' | 'rejected' | 'cancelled' | 'expired';
export type MessageType = 'text' | 'image' | 'voice' | 'system';
export type VerifStatus = 'pending' | 'approved' | 'rejected';
export type ReportStatus = 'open' | 'resolved_banned' | 'resolved_no_action';
export type StaffRole = 'supervisor' | 'member';
export type StaffAction =
  | 'verify' | 'reject_verification' | 'ban' | 'unban'
  | 'open_report_chat' | 'resolve_report' | 'reset_password'
  | 'create_member' | 'deactivate_member' | 'activate_member'
  | 'delete_member' | 'reset_member_password';

export const STAFF_ACTIONS: StaffAction[] = [
  'verify', 'reject_verification', 'ban', 'unban', 'open_report_chat', 'resolve_report',
  'reset_password', 'create_member', 'deactivate_member', 'activate_member', 'delete_member',
  'reset_member_password',
];

export type Profile = {
  id: string;
  username: string;
  full_name: string;
  status: UserStatus;
  rating_avg: number;
  rating_count: number;
  completed_trades: number;
  language: string;
  created_at: string;
};

export type ProfileLite = Pick<Profile, 'id' | 'username' | 'full_name' | 'status' | 'rating_avg' | 'rating_count' | 'completed_trades'>;

export type Staff = {
  id: string;
  username: string;
  full_name: string;
  role: StaffRole;
  linked_profile_id: string | null;
  is_active: boolean;
  must_change_password: boolean;
  deleted_at: string | null;
  created_by: string | null;
  created_at: string;
};

export type StaffDirectoryRow = Pick<Staff, 'id' | 'username' | 'full_name' | 'role' | 'is_active' | 'deleted_at'>;

export type VerificationRequest = {
  id: string;
  user_id: string;
  whatsapp: string;
  passport_paths: string[];
  passport_number: string | null;
  status: VerifStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  reject_reason: string | null;
  created_at: string;
};

export type Offer = {
  id: string;
  owner_id: string;
  have_currency: Currency;
  want_currency: Currency;
  rate: number;
  total_amount: number;
  remaining_amount: number;
  allow_partial: boolean;
  status: OfferStatus;
};

export type Trade = {
  id: string;
  offer_id: string;
  owner_id: string;
  taker_id: string;
  amount: number;
  rate: number;
  counter_amount: number;
  status: TradeStatus;
  owner_confirmed_at: string | null;
  taker_confirmed_at: string | null;
  started_at: string;
  expires_at: string;
  closed_at: string | null;
  closed_by: string | null;
};

export type Message = {
  id: string;
  trade_id: string;
  sender_id: string | null;
  type: MessageType;
  body: string | null;
  media_path: string | null;
  duration_sec: number | null;
  reply_to_id: string | null;
  system_event: string | null;
  read_at: string | null;
  created_at: string;
};

export type Report = {
  id: string;
  trade_id: string;
  reporter_id: string;
  reported_id: string;
  description: string;
  status: ReportStatus;
  handled_by: string | null;
  handled_at: string | null;
  resolution_note: string | null;
  created_at: string;
};

export type BannedIdentity = {
  id: string;
  user_id: string;
  whatsapp: string | null;
  passport_number: string | null;
  reason: string;
  report_id: string | null;
  banned_by: string;
  created_at: string;
  lifted_at: string | null;
  lifted_by: string | null;
  lift_reason: string | null;
};

export type StaffLog = {
  id: number;
  staff_id: string;
  action: StaffAction;
  target_user_id: string | null;
  target_id: string | null;
  note: string | null;
  created_at: string;
};
