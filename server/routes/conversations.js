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

module.exports = router;
