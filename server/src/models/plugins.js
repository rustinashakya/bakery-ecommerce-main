/** Shared JSON options: virtuals on, no __v, no duplicate `id`. */
export const jsonOptions = (extraTransform) => ({
  virtuals: true,
  versionKey: false,
  transform(doc, ret) {
    delete ret.id;
    delete ret.__v;
    if (extraTransform) extraTransform(doc, ret);
    return ret;
  },
});
