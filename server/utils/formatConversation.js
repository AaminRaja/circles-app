// Shapes a conversation for one viewer. participants must be populated.
module.exports = function formatConversation(conversation, meId) {
  const me = String(meId);
  const other = conversation.participants.find((p) => String(p._id) !== me);
  const counts = conversation.unreadCounts;

  return {
    _id: conversation._id,
    otherUser: other ? { _id: other._id, username: other.username } : null,
    lastMessageText: conversation.lastMessageText,
    lastMessageSender: conversation.lastMessageSender,
    lastMessageAt: conversation.lastMessageAt,
    unreadCount: (counts instanceof Map ? counts.get(me) : counts?.[me]) ?? 0,
  };
};
