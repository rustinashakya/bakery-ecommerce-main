import { CakeSlice } from 'lucide-react';
import EmptyState from '../../components/ui/EmptyState';
import Button from '../../components/ui/Button';

export default function NotFound() {
  return (
    <div className="container-page py-10">
      <EmptyState
        icon={CakeSlice}
        title="This page crumbled"
        description="We couldn’t find what you were looking for. It may have moved, or it was eaten."
        action={
          <>
            <Button to="/">Back home</Button>
            <Button to="/shop" variant="secondary">
              Browse the bakery
            </Button>
          </>
        }
      />
    </div>
  );
}
