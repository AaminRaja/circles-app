const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const requireAuth = require("../middleware/requireAuth");
const Block = require("../models/Block");
const handleRouteError = require("../utils/handleRouteError");
const User = require("../models/User");

router.post("/:userId", requireAuth, async (req, res) => {
  try {
    const { userId: me } = req.user;
    const { userId: otherId } = req.params;

    if (!mongoose.isValidObjectId(otherId)) {
      return res.status(400).json({ message: "Invalid user id" });
    }

    if (String(otherId) === String(me)) {
      return res.status(400).json({ message: "You can't block yourself" });
    }

    if (!(await User.exists({ _id: otherId }))) {
      return res.status(404).json({ message: "User not found" });
    }

    try {
      const block = await Block.create({ blocker: me, blocked: otherId });
      return res.status(201).json({ block });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(200).json({ message: "Already blocked" });
      }
      throw error;
    }
  } catch (error) {
    handleRouteError(error, res, "Failed to block user");
  }
});

// DELETE /api/blocks/:userId — unblock
router.delete("/:userId", requireAuth, async (req, res) => {
  try {
    const { userId: me } = req.user;
    const { userId: otherId } = req.params;

    if (!mongoose.isValidObjectId(otherId)) {
      return res.status(400).json({ message: "Invalid user id" });
    }

    await Block.deleteOne({ blocker: me, blocked: otherId });
    res.status(200).json({ message: "Unblocked" });
  } catch (error) {
    handleRouteError(error, res, "Failed to unblock user");
  }
});

module.exports = router;
