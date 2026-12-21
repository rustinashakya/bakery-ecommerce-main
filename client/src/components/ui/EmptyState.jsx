export default function EmptyState({ icon: Icon, title, description, action, className = '', compact = false }) {
  return (
    <div className={`flex flex-col items-center text-center ${compact ? 'py-8' : 'py-16'} ${className}`}>
      {Icon && (
        <div className="mb-5 flex size-20 items-center justify-center rounded-full bg-terracotta-light/70 text-terracotta ring-8 ring-terracotta-light/30">
          <Icon className="size-9" strokeWidth={1.5} aria-hidden />
        </div>
      )}
      <h3 className="text-2xl font-semibold">{title}</h3>
      {description && <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">{description}</p>}
      {action && <div className="mt-6 flex flex-wrap justify-center gap-3">{action}</div>}
    </div>
  );
}
