const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const requireAuth = require("../middleware/requireAuth");
const Conversation = require("../models/Conversation");
const User = require("../models/User");
const pairKey = require("../utils/pairKey");
const handleRouteError = require("../utils/handleRouteError");
const Message = require("../models/Message");
const Block = require("../models/Block");
const { getIO } = require("../sockets");
const uploadMessageImage = require("../middleware/uploadMessageImage");
const discardUpload = require("../utils/discardUpload");
const formatConversation = require("../utils/formatConversation");
const escapeRegex = require("../utils/escapeRegex");

// Returns the conversation only if `me` is one of its participants
async function findMyConversation(id, me) {
  if (!mongoose.isValidObjectId(id)) return null;
  return Conversation.findOne({ _id: id, participants: me });
}

// POST /api/conversations  { userId } — find or create the 1:1 conversation
router.post("/", requireAuth, async (req, res) => {
  try {
    const { userId: me } = req.user;
    const { userId: otherId } = req.body;

    if (!mongoose.isValidObjectId(otherId)) {
      return res.status(400).json({ message: "Invalid user id" });
    }
    if (String(otherId) === String(me)) {
      return res.status(400).json({ message: "You can't message yourself" });
    }

    const otherUser = await User.exists({ _id: otherId });
    if (!otherUser) {
      return res.status(404).json({ message: "User not found" });
    }

    const key = pairKey(me, otherId);
    let conversation;
    try {
      conversation = await Conversation.findOneAndUpdate(
        { pairKey: key },
        {
          $setOnInsert: {
            participants: [me, otherId],
          },
        },
        { upsert: true, new: true },
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
      conversation = await Conversation.findOne({ pairKey: key });
    }
    res.status(200).json({ conversation });
  } catch (error) {
    handleRouteError(error, res, "Failed to open conversation");
  }
});

// GET /api/conversations/search?q=  (must be above the "/:id" routes)
router.get("/search", requireAuth, async (req, res) => {
  try {
    const { userId: me } = req.user;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

    if (!q) return res.status(200).json({ messaged: [], others: [] });
    if (q.length > 50) {
      return res.status(400).json({ message: "Search text is too long" });
    }
    const regex = new RegExp(escapeRegex(q), "i");

    const conversations = await Conversation.find({
      participants: me,
      lastMessageAt: { $ne: null },
    })
      .select("participants")
      .lean();

    const conversationMap = new Map();
    conversations.forEach((conv) => {
      const otherId = conv.participants.find((p) => String(p) !== String(me));
      if (otherId) {
        conversationMap.set(String(otherId), conv._id);
      }
    });

    const messaged = await User.find({
      _id: { $in: Array.from(conversationMap.keys()) },
      username: regex,
    })
      .select("username")
      .limit(20)
      .lean();

    messaged.forEach((user) => {
      user.conversationId = conversationMap.get(String(user._id));
    });

    const others = await User.find({
      _id: { $nin: [...conversationMap.keys(), String(me)] },
      username: regex,
    })
      .select("username")
      .sort("username")
      .limit(20)
      .lean();

    res.status(200).json({ messaged, others });
  } catch (error) {
    handleRouteError(error, res, "Failed to search");
  }
});

// GET /api/conversations/unread-count — total unread messages for me
router.get("/unread-count", requireAuth, async (req, res) => {
  try {
    const { userId: me } = req.user;

    // TODO (you): find my conversations where MY counter is above zero.
    // The filter key is a dynamic path: [`unreadCounts.${me}`]: { $gt: 0 }
    // Add participants: me as well, so the participants index narrows it.
    // Select only that one field (.select(`unreadCounts.${me}`)) and use
    // .lean().
    const conversations = await Conversation.find({
      participants: me,
      [`unreadCounts.${me}`]: { $gt: 0 },
    })
      .select(`unreadCounts.${me}`)
      .lean();

    // TODO (you): add up my counter from each result.
    // With .lean(), unreadCounts is a plain object, so read it with
    // conv.unreadCounts[String(me)].
    const total = conversations.reduce((sum, conv) => {
      const count = conv.unreadCounts[String(me)] || 0;
      return sum + count;
    }, 0);

    res.status(200).json({ unreadCount: total });
  } catch (error) {
    handleRouteError(error, res, "Failed to get unread count");
  }
});

// POST /api/conversations/:id/messages  { text }
router.post(
  "/:id/messages",
  requireAuth,
  uploadMessageImage,
  async (req, res) => {
    console.log("req", req.body, req.file);
    let messageCreated = false;
    try {
      const reject = async (status, message) => {
        await discardUpload(req.file);
        return res.status(status).json({ message });
      };

      const { userId: me } = req.user;
      const { id } = req.params;

      const conversation = await findMyConversation(id, me);
      if (!conversation) {
        return reject(404, "Conversation not found");
      }

      const otherId = conversation.participants.find(
        (p) => String(p) !== String(me),
      );

      const text =
        typeof req.body.text === "string" ? req.body.text.trim() : "";
      const hasImage = Boolean(req.file);

      if (!text && !hasImage) {
        return reject(400, "A message needs text or an image");
      }
      if (text.length > 2000) {
        return reject(400, "Text cannot exceed 2000 characters");
      }

      const block = await Block.findOne({
        $or: [
          { blocker: me, blocked: otherId },
          { blocker: otherId, blocked: me },
        ],
      });

      if (block) {
        const iBlockedThem = String(block.blocker) === String(me);
        return reject(
          403,
          iBlockedThem
            ? "Unblock this user to send messages"
            : "You can't send messages to this user",
        );
      }

      const message = await Message.create({
        conversation: conversation._id,
        sender: me,
        text: text || undefined,
        imageUrl: req.file?.path,
      });

      messageCreated = true;

      await message.populate("sender", "username");

      const update = {
        $set: {
          lastMessageText: message.text
            ? message.text.slice(0, 100)
            : "📷 Photo",
          lastMessageSender: message.sender._id,
          lastMessageAt: message.createdAt,
        },
        $inc: {
          [`unreadCounts.${otherId}`]: 1,
        },
      };

      await Conversation.updateOne({ _id: conversation._id }, update);

      try {
        const io = getIO();
        io.to(`user:${otherId}`).emit("message:new", message);
        io.to(`user:${me}`).emit("message:new", message);
      } catch (error) {
        console.error("Socket emit failed:", error);
      }

      res.status(201).json({ message });
    } catch (error) {
      if (!messageCreated) await discardUpload(req.file);
      handleRouteError(error, res, "Failed to send message");
    }
  },
);

// GET /api/conversations - lists conversations (cursor on lastMessageAt, hides empty ones)
router.get("/", requireAuth, async (req, res) => {
  try {
    const { userId: me } = req.user;
    const limit = Math.min(parseInt(req.query.limit) || 20, 50);
    const { before } = req.query;

    // lastMessageAt: { $ne: null } hides conversations with no messages yet
    const filter = { participants: me, lastMessageAt: { $ne: null } };

    if (before) {
      const beforeDate = new Date(before);
      if (Number.isNaN(beforeDate.getTime())) {
        return res.status(400).json({ message: "Invalid cursor" });
      }
      filter.lastMessageAt = { $lt: beforeDate };
    }

    const results = await Conversation.find(filter)
      .sort({ lastMessageAt: -1 })
      .limit(limit + 1)
      .populate("participants", "username");

    const hasMore = results.length > limit;
    const conversations = results
      .slice(0, limit)
      .map((c) => formatConversation(c, me));

    res.status(200).json({ conversations, hasMore });
  } catch (error) {
    handleRouteError(error, res, "Failed to fetch conversations");
  }
});

// GET /:id returns one conversation with blockedByMe and blockedMe
router.get("/:id", requireAuth, async (req, res) => {
  try {
    const { userId: me } = req.user;
    const { id } = req.params;

    const conversation = await findMyConversation(id, me);
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found" });
    }

    const otherId = conversation.participants.find(
      (p) => String(p) !== String(me),
    );

    await conversation.populate("participants", "username");

    const blocks = await Block.find({
      $or: [
        { blocker: me, blocked: otherId },
        { blocker: otherId, blocked: me },
      ],
    });

    const blockedByMe = blocks.some((b) => String(b.blocker) === String(me));
    const blockedMe = blocks.some((b) => String(b.blocker) !== String(me));

    res.status(200).json({
      conversation: formatConversation(conversation, me),
      blockedByMe,
      blockedMe,
    });
  } catch (error) {
    handleRouteError(error, res, "Failed to fetch conversation");
  }
});

// GET /:id/messages loads messages with the before cursor
router.get("/:id/messages", requireAuth, async (req, res) => {
  try {
    const { userId: me } = req.user;
    const { id } = req.params;
    const limit = Math.min(parseInt(req.query.limit) || 30, 50);
    const { before } = req.query;

    const conversation = await findMyConversation(id, me);
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found" });
    }

    const filter = { conversation: conversation._id };
    if (before) {
      if (!mongoose.isValidObjectId(before)) {
        return res.status(400).json({ message: "Invalid cursor" });
      }
      filter._id = { $lt: before };
    }

    const results = await Message.find(filter)
      .sort({ _id: -1 })
      .limit(limit + 1)
      .populate("sender", "username");

    const hasMore = results.length > limit;
    // drop the probe item, then flip to oldest-to-newest for display
    const messages = results.slice(0, limit).reverse();

    res.status(200).json({ messages: messages.slice(0, limit), hasMore });
  } catch (error) {
    handleRouteError(error, res, "Failed to fetch messages");
  }
});

// PATCH /:id/read marks messages as read
router.patch("/:id/read", requireAuth, async (req, res) => {
  try {
    const { userId: me } = req.user;
    const { id } = req.params;

    const conversation = await findMyConversation(id, me);
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found" });
    }

    await Conversation.updateOne(
      { _id: conversation._id },
      { $set: { [`unreadCounts.${me}`]: 0 } },
    );

    res.status(200).json({ unreadCount: 0 });
  } catch (error) {
    handleRouteError(error, res, "Failed to mark as read");
  }
});

module.exports = router;
