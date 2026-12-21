import mongoose from 'mongoose';
import { slugify } from '../utils/helpers.js';
import { jsonOptions } from './plugins.js';

const { Schema } = mongoose;

const categorySchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, minlength: 2, maxlength: 50 },
    slug: { type: String, required: true, unique: true, lowercase: true, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    image: {
      url: { type: String, default: '' },
      publicId: { type: String, default: '' },
    },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0, min: 0, max: 999 },
  },
  { timestamps: true, id: false, toJSON: jsonOptions() },
);

categorySchema.index({ isActive: 1, sortOrder: 1 });

categorySchema.pre('validate', function setSlug() {
  if (this.isModified('name') || !this.slug) this.slug = slugify(this.name || '');
});

export const Category = mongoose.models.Category || mongoose.model('Category', categorySchema);
export default Category;
