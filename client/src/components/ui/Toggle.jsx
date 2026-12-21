export default function Toggle({ checked, onChange, label, disabled, srOnlyLabel = false }) {
  return (
    <label className={`inline-flex items-center gap-2.5 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <input type="checkbox" role="switch" className="peer sr-only" checked={!!checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
      <span className="relative h-6 w-11 shrink-0 rounded-full bg-line transition peer-checked:bg-sage peer-focus-visible:ring-2 peer-focus-visible:ring-terracotta peer-focus-visible:ring-offset-2 after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5" />
      <span className={srOnlyLabel ? 'sr-only' : 'text-sm font-medium text-ink-soft'}>{label}</span>
    </label>
  );
}
