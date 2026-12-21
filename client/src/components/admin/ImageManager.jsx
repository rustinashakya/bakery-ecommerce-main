import { useRef, useState } from 'react';
import { ImagePlus, Star, Trash2, UploadCloud } from 'lucide-react';
import Spinner from '../ui/Spinner';
import { productsApi } from '../../api/services';
import { useToast } from '../../context/ToastContext';
import { useSettings } from '../../context/SettingsContext';
import { mbLabel, mimeLabel } from '../../utils/settings';

/** Drag-and-drop multi-image upload (contract §5.6–5.8). First image = primary. */
export default function ImageManager({ product, onChange }) {
  const toast = useToast();
  const inputRef = useRef(null);
  const [drag, setDrag] = useState(false);
  const [progress, setProgress] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const { limits } = useSettings();
  const images = product.images || [];
  const maxImages = limits?.maxProductImages ?? 0;
  const allowedMime = limits?.allowedImageMime || [];
  const maxBytes = limits?.maxUploadBytes ?? 0;
  const remaining = Math.max(0, maxImages - images.length);

  const upload = async (fileList) => {
    const files = [...fileList];
    if (!files.length) return;
    if (!limits) return toast.error('Upload limits are still loading — please try again in a moment.');
    const bad = files.find((f) => !allowedMime.includes(f.type));
    if (bad) return toast.error(`${bad.name}: only ${mimeLabel(allowedMime)} images are allowed.`);
    const big = files.find((f) => f.size > maxBytes);
    if (big) return toast.error(`${big.name} is larger than ${mbLabel(maxBytes)}.`);
    if (files.length > remaining) return toast.error(`You can add ${remaining} more image(s) (max ${maxImages}).`);
    setProgress(0);
    try {
      const res = await productsApi.uploadImages(product._id, files, product.name, (e) => e.total && setProgress(Math.round((e.loaded / e.total) * 100)));
      onChange(res.data.product);
      toast.success(res.message || 'Images uploaded');
    } catch (err) {
      toast.error(err);
    } finally {
      setProgress(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const remove = async (img) => {
    setBusyId(img._id);
    try {
      const res = await productsApi.deleteImage(product._id, img._id);
      onChange(res.data.product);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusyId(null);
    }
  };

  const makePrimary = async (img) => {
    setBusyId(img._id);
    try {
      const ids = [img._id, ...images.filter((i) => i._id !== img._id).map((i) => i._id)];
      const res = await productsApi.reorderImages(product._id, ids);
      onChange(res.data.product);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      {images.length > 0 && (
        <ul className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {images.map((img, i) => (
            <li key={img._id} className="group relative aspect-square overflow-hidden rounded-xl border border-line bg-cream-dark">
              <img src={img.url} alt={img.alt || ''} className="size-full object-cover" />
              {i === 0 && <span className="absolute top-1.5 left-1.5 rounded-md bg-ink/80 px-1.5 py-0.5 text-[10px] font-bold text-cream">Primary</span>}
              <div className="absolute inset-x-0 bottom-0 flex justify-end gap-1 bg-gradient-to-t from-ink/70 p-1.5 opacity-100 transition sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                {busyId === img._id ? (
                  <Spinner className="size-5 text-white" />
                ) : (
                  <>
                    {i > 0 && (
                      <button type="button" onClick={() => makePrimary(img)} className="rounded-md bg-white/90 p-1 text-ink hover:bg-white" aria-label="Make primary image">
                        <Star className="size-3.5" />
                      </button>
                    )}
                    <button type="button" onClick={() => remove(img)} className="rounded-md bg-white/90 p-1 text-danger hover:bg-white" aria-label="Delete image">
                      <Trash2 className="size-3.5" />
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {remaining > 0 ? (
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            upload(e.dataTransfer.files);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-7 text-center transition ${drag ? 'border-terracotta bg-terracotta-light/50' : 'border-line bg-cream/50 hover:border-terracotta/50'}`}
        >
          {progress !== null ? (
            <>
              <Spinner className="size-7 text-terracotta" />
              <p className="mt-2 text-sm font-semibold">Uploading… {progress}%</p>
            </>
          ) : (
            <>
              {drag ? <UploadCloud className="size-8 text-terracotta" aria-hidden /> : <ImagePlus className="size-8 text-muted" aria-hidden />}
              <p className="mt-2 text-sm font-semibold">Drop images here or click to browse</p>
              <p className="text-xs text-muted">{mimeLabel(allowedMime)} · up to {mbLabel(maxBytes)} each · {remaining} slot(s) left</p>
            </>
          )}
          <input ref={inputRef} type="file" accept={allowedMime.join(',') || 'image/*'} multiple className="sr-only" onChange={(e) => upload(e.target.files)} disabled={progress !== null} />
        </label>
      ) : (
        <p className="text-xs text-muted">Maximum of {maxImages} images reached.</p>
      )}
    </div>
  );
}
