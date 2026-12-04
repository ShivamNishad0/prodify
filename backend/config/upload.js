const multer = require('multer');
const path = require('path');
const fs = require('fs');
const cloudinary = require('cloudinary').v2;

const isCloudinaryConfigured = Boolean(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET
);

if (isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

/**
 * Create a Multer upload middleware configured for Cloudinary (memoryStorage)
 * when credentials are present, or local diskStorage otherwise.
 */
function createUploader({ subfolder, maxSizeMB = 5, allowedTypes, errorMessage }) {
  const storage = isCloudinaryConfigured
    ? multer.memoryStorage()
    : multer.diskStorage({
        destination(req, file, cb) {
          const uploadDir = path.join(__dirname, '..', 'uploads', subfolder);
          if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
          }
          cb(null, uploadDir);
        },
        filename(req, file, cb) {
          const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
          cb(null, uniqueSuffix + path.extname(file.originalname));
        },
      });

  return multer({
    storage,
    limits: { fileSize: maxSizeMB * 1024 * 1024 },
    fileFilter(req, file, cb) {
      const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
      const mimetype = allowedTypes.test(file.mimetype);
      if (extname && mimetype) {
        return cb(null, true);
      }
      cb(new Error(errorMessage || 'File type not allowed!'));
    },
  });
}

/**
 * Persist an uploaded Multer file to Cloudinary (if configured) or return its local URL path.
 */
function saveUploadedFile(file, subfolder, resourceType = 'auto') {
  if (!file) return Promise.resolve(null);

  if (!isCloudinaryConfigured) {
    return Promise.resolve(`/uploads/${subfolder}/${file.filename}`);
  }

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `prodify/${subfolder}`,
        resource_type: resourceType,
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result.secure_url);
      }
    );
    stream.end(file.buffer);
  });
}

/**
 * Remove a temporary local file if Multer wrote one to disk before validation failed.
 */
function cleanupLocalTempFile(file) {
  if (file && file.path && fs.existsSync(file.path)) {
    fs.unlinkSync(file.path);
  }
}

/**
 * Delete a stored file from Cloudinary or local disk based on its stored URL/path.
 */
async function deleteUploadedFile(fileUrl) {
  if (!fileUrl) return;

  if (fileUrl.startsWith('http://') || fileUrl.startsWith('https://')) {
    if (!isCloudinaryConfigured) return;

    try {
      const match = fileUrl.match(/\/(image|video|raw)\/upload\/(?:v\d+\/)?(.+)$/);
      if (!match) return;

      const resourceType = match[1];
      const pathWithExt = match[2];
      const publicId =
        resourceType === 'raw' ? pathWithExt : pathWithExt.replace(/\.[^/.]+$/, '');

      await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
    } catch (err) {
      console.warn('Cloudinary delete warning:', err.message);
    }
    return;
  }

  const localPath = path.join(__dirname, '..', fileUrl);
  if (fs.existsSync(localPath)) {
    fs.unlinkSync(localPath);
  }
}

module.exports = {
  isCloudinaryConfigured,
  createUploader,
  saveUploadedFile,
  cleanupLocalTempFile,
  deleteUploadedFile,
};
