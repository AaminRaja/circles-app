import api from "./client";

export const getOrCreateConversation = (userId) =>
  api.post("/conversations", { userId }).then((res) => res.data);