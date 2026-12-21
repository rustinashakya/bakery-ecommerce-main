import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Banknote } from 'lucide-react';
import Button from '../ui/Button';
import { ordersApi } from '../../api/services';
import { useToast } from '../../context/ToastContext';

/** Switches an unpaid online order to Cash on Delivery, then opens its confirmation page. */
export default function SwitchToCodButton({ orderId, onError, ...rest }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [switching, setSwitching] = useState(false);

  const switchToCod = async () => {
    setSwitching(true);
    try {
      const res = await ordersApi.switchToCod(orderId);
      toast.success(res.message || 'Switched to Cash on Delivery');
      navigate(`/order-confirmation/${res.data?.order?._id || orderId}`, { replace: true });
    } catch (err) {
      toast.error(err);
      setSwitching(false);
      onError?.(err);
    }
  };

  return (
    <Button onClick={switchToCod} loading={switching} {...rest}>
      {!switching && <Banknote className="size-4" />} Switch to Cash on Delivery
    </Button>
  );
}
