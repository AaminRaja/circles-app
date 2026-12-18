const cloudinary = require("../config/cloudinary");

module.exports = async function discardUpload(file) {
  if (!file) return;
  try {
    // with multer-storage-cloudinary, filename is the Cloudinary public id
    await cloudinary.uploader.destroy(file.filename);
  } catch (error) {
    console.error("Failed to discard uploaded image:", error);
  }
};
