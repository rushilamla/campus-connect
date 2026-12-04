export type ChatRow = {
  id: string;
  peer: string;
  handle: string;
  role: string;
  status: "active" | "pending" | "declined";
  incoming: boolean;
  stopped: boolean;
  can_send: boolean;
  updated_at: string;
  preview: string;
  unread: number;
  seen_seq: number | null;
};
export type ChatMessage = {
  seq: number;
  client_id: string;
  sender: string;
  body: string;
  sent_at: string;
};
export type ChatPerson = { id: string; handle: string; role: string };
