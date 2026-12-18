const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const User = require("../models/User");
const handleRouteError = require("../utils/handleRouteError");

// GET /api/users/:id — public profile, safe fields only
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(404).json({ message: "User not found" });
    }

    const user = await User.findById(id).select("username createdAt");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    res.status(200).json({ user });
  } catch (error) {
    handleRouteError(error, res, "Failed to fetch user");
  }
});

module.exports = router;
