export type ReactionMap = Record<string, string[]>;
export type AccentName = 'indigo' | 'violet' | 'rose' | 'emerald' | 'sky';
export type ThemeMode = 'system' | 'light' | 'dark';
export type BannerColor = 'indigo' | 'violet' | 'rose' | 'emerald' | 'sky' | 'amber' | 'slate';
/** Client-only delivery state for messages that haven't been confirmed by the server yet. */
export type SendStatus = 'sending' | 'failed';

export interface Profile {
  id: string;
  username: string;
  friend_code: string;
  created_at: string;
  is_admin?: boolean;
  avatar_url?: string | null;
  avatar_path?: string | null;
  display_name?: string | null;
  bio?: string | null;
  status_text?: string | null;
  banner_color?: string | null;
  last_seen_at?: string | null;
  show_online_status?: boolean;
}

export interface Conversation {
  id: string;
  user1_id: string;
  user2_id: string;
  pair_key: string;
  pinned_message_id?: string | null;
  created_at: string;
  partner?: Profile;
}

export interface ConversationPref {
  conversation_id: string;
  user_id: string;
  pinned_at: string | null;
  archived: boolean;
  muted: boolean;
  cleared_before_at: string | null;
  updated_at?: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name: string;
  text: string;
  image_url: string | null;
  image_path: string | null;
  audio_url?: string | null;
  audio_path?: string | null;
  audio_duration_ms?: number | null;
  file_url?: string | null;
  file_path?: string | null;
  file_name?: string | null;
  file_type?: string | null;
  file_size?: number | null;
  reactions: ReactionMap;
  is_edited: boolean;
  edited_at: string | null;
  created_at: string;
  reply_to_id?: string | null;
  reply_to_text?: string | null;
  reply_to_sender?: string | null;
  delivered_at?: string | null;
  read_at?: string | null;
  is_view_once?: boolean;
  viewed_at?: string | null;
  /** Never stored in the database. */
  status?: SendStatus;
}

export interface PendingChat {
  id: string;
  requester_id: string;
  recipient_username: string;
  created_at: string;
}

export interface ChatSummary extends Conversation {
  last: Message | null;
  unread: number;
  pinnedAt?: string | null;
  archived?: boolean;
  muted?: boolean;
  clearedBeforeAt?: string | null;
}

export interface GifItem {
  id: string;
  title: string;
  previewUrl: string;
  gifUrl: string;
  width: number;
  height: number;
}

export interface Settings {
  sound: boolean;
  notifications: boolean;
  accent: AccentName;
  theme: ThemeMode;
  showOnlineStatus: boolean;
}
