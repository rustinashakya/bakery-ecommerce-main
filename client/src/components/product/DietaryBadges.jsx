import { Leaf, Egg, WheatOff, CandyOff } from 'lucide-react';
import Badge from '../ui/Badge';

const ICONS = { Eggless: Egg, Vegan: Leaf, 'Gluten-Free': WheatOff, 'Sugar-Free': CandyOff };

export default function DietaryBadges({ tags = [], size = 'sm', className = '' }) {
  if (!tags.length) return null;
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {tags.map((t) => (
        <Badge key={t} tone="sage" icon={ICONS[t]} size={size}>
          {t}
        </Badge>
      ))}
    </div>
  );
}
