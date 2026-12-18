const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema(
  {
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    text: { type: String, trim: true, maxlength: 2000 },
    imageUrl: { type: String },
  },
  { timestamps: true },
);

// Supports "latest N messages" and "N messages before this _id"
messageSchema.index({ conversation: 1, _id: -1 });

messageSchema.pre("validate", function () {
  if (!this.text && !this.imageUrl) {
    throw new Error("A message needs text or an image");
  }
});

module.exports = mongoose.model("Message", messageSchema);
