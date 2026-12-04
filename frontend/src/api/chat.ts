import api from "./axios";

export interface Conversation {
  id: number;
  title: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ChatProductCard {
  id: number;
  name: string;
  slug: string;
  brand: string;
  price: string;
  discount_price: string | null;
  image_url: string | null;
  reason: string | null;
  stock: number;
  sizes: string[];
  colors: string[];
}

export interface ChatMessageRecord {
  id: number;
  role: "user" | "assistant" | "system";
  content: string;
  ai_provider_used: string | null;
  created_at: string;
  ui: unknown[] | null;
  stopped: boolean;
}

export async function fetchConversations(): Promise<Conversation[]> {
  const response = await api.get<Conversation[]>("/chat/conversations/");
  return response.data;
}

export async function fetchConversationMessages(
  conversationId: number
): Promise<ChatMessageRecord[]> {
  const response = await api.get<ChatMessageRecord[]>(
    `/chat/conversations/${conversationId}/messages/`
  );
  return response.data;
}

export async function renameConversation(
  conversationId: number,
  title: string
): Promise<Conversation> {
  const response = await api.patch<Conversation>(
    `/chat/conversations/${conversationId}/`,
    { title }
  );
  return response.data;
}

/** Soft delete: the conversation is hidden from the list until restored. */
export async function deleteConversation(conversationId: number): Promise<void> {
  await api.delete(`/chat/conversations/${conversationId}/`);
}

export async function restoreConversation(conversationId: number): Promise<Conversation> {
  const response = await api.patch<Conversation>(
    `/chat/conversations/${conversationId}/`,
    { is_active: true }
  );
  return response.data;
}
