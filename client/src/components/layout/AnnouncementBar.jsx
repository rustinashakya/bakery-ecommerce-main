import { Link } from 'react-router-dom';
import { Megaphone } from 'lucide-react';
import { useSettings } from '../../context/SettingsContext';
import { settingsLink } from '../../utils/settings';

/** Site-wide announcement (settings.announcement). Renders nothing while loading or if settings failed. */
export default function AnnouncementBar() {
  const { settings } = useSettings();
  const a = settings?.announcement;
  if (!a?.enabled || !a.text) return null;
  const link = a.linkLabel ? settingsLink(a.linkUrl) : null;
  const linkCls = 'ml-2 font-semibold underline underline-offset-2 hover:text-white';
  return (
    <div className="no-print bg-terracotta-deep text-cream" role="region" aria-label="Announcement">
      <p className="container-page flex items-center justify-center gap-2 py-2 text-center text-xs sm:text-sm">
        <Megaphone className="size-4 shrink-0" aria-hidden />
        <span>
          {a.text}
          {link &&
            (link.internal ? (
              <Link to={link.href} className={linkCls}>
                {a.linkLabel}
              </Link>
            ) : (
              <a href={link.href} className={linkCls} target="_blank" rel="noopener noreferrer">
                {a.linkLabel}
              </a>
            ))}
        </span>
      </p>
    </div>
  );
}
