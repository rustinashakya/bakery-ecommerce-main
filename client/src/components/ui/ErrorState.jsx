import { CloudOff } from 'lucide-react';
import Button from './Button';

export default function ErrorState({ error, onRetry, title = "Something didn't rise", className = '' }) {
  return (
    <div role="alert" className={`flex flex-col items-center py-14 text-center ${className}`}>
      <div className="mb-4 flex size-16 items-center justify-center rounded-full bg-danger-light text-danger">
        <CloudOff className="size-7" aria-hidden />
      </div>
      <h3 className="text-xl font-semibold">{title}</h3>
      <p className="mt-2 max-w-md text-sm text-muted">{error?.message || 'We could not load this right now.'}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-5" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
