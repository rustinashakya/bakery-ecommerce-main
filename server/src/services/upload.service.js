import cloudinary from '../config/cloudinary.js';
import AppError from '../utils/AppError.js';

/**
 * Cloudinary wrapper. Exported as an object so tests can jest.spyOn(uploadService, 'uploadBuffer').
 */
export const uploadService = {
  uploadBuffer(buffer, folder) {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({ folder, resource_type: 'image' }, (err, result) => {
        if (err || !result) return reject(new AppError(502, 'UPLOAD_FAILED', 'Image upload failed. Please try again.'));
        return resolve({ url: result.secure_url, publicId: result.public_id });
      });
      stream.end(buffer);
    });
  },

  async uploadMany(files, folder) {
    const results = await Promise.allSettled(files.map((f) => uploadService.uploadBuffer(f.buffer, folder)));
    const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    if (ok.length !== files.length) {
      await uploadService.destroyMany(ok.map((r) => r.publicId));
      throw new AppError(502, 'UPLOAD_FAILED', 'Image upload failed. Please try again.');
    }
    return ok;
  },

  async destroy(publicId) {
    if (!publicId) return;
    try {
      // invalidate: purge CDN caches so the URL stops serving right away
      await cloudinary.uploader.destroy(publicId, { resource_type: 'image', invalidate: true });
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') console.error('[cloudinary] destroy failed for', publicId, err?.message);
    }
  },

  async destroyMany(publicIds) {
    await Promise.all((publicIds || []).filter(Boolean).map((id) => uploadService.destroy(id)));
  },
};

export default uploadService;
