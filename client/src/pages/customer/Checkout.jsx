import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Store, Truck, CalendarDays, MapPin, Plus, Wallet, Banknote, CreditCard, Smartphone, ShoppingBag, AlertTriangle, Check, PenLine } from 'lucide-react';
import Button from '../../components/ui/Button';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import Skeleton, { LoadingBlock } from '../../components/ui/Skeleton';
import Modal from '../../components/ui/Modal';
import PriceBreakdown from '../../components/cart/PriceBreakdown';
import CouponForm from '../../components/cart/CouponForm';
import { lineOptions } from '../../utils/cart';
import AddressForm from '../../components/checkout/AddressForm';
import ConfirmEmailPanel from '../../components/checkout/ConfirmEmailPanel';
import EsewaRedirectForm from '../../components/checkout/EsewaRedirectForm';
import KhaltiRedirect from '../../components/checkout/KhaltiRedirect';
import StripeRedirect from '../../components/checkout/StripeRedirect';
import Badge from '../../components/ui/Badge';
import useApi from '../../hooks/useApi';
import { authApi, ordersApi } from '../../api/services';
import { lineKey, useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatNPR, formatScheduledDate, formatSlot } from '../../utils/format';
import { useSettings } from '../../context/SettingsContext';
import { listLabel } from '../../utils/settings';

const REASON = { PAST: 'Passed', LEAD_TIME: 'Too soon', FULL: 'Full' };

function Step({ n, title, children, icon: Icon }) {
  return (
    <section className="card p-5 sm:p-6" aria-labelledby={`step-${n}`}>
      <h2 id={`step-${n}`} className="mb-5 flex items-center gap-3 text-xl font-semibold">
        <span className="flex size-8 items-center justify-center rounded-full bg-ink font-sans text-sm text-cream">{n}</span>
        {Icon && <Icon className="size-5 text-terracotta" aria-hidden />}
        {title}
      </h2>
      {children}
    </section>
  );
}

function ChoiceCard({ checked, onChange, name, value, icon: Icon, title, description, badge, disabled = false }) {
  return (
    <label className={disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} disabled={disabled} className="peer sr-only" />
      <span className="flex h-full items-start gap-3 rounded-2xl border border-line bg-white p-4 transition peer-checked:border-terracotta peer-checked:bg-terracotta-light/50 peer-checked:ring-1 peer-checked:ring-terracotta peer-focus-visible:ring-2 peer-focus-visible:ring-terracotta hover:border-terracotta/40">
        <Icon className="mt-0.5 size-5 shrink-0 text-terracotta-deep" aria-hidden />
        <span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
            {title}
            {badge && (
              <Badge tone="honey" size="xs">
                {badge}
              </Badge>
            )}
          </span>
          <span className="mt-0.5 block text-xs text-muted">{description}</span>
        </span>
      </span>
    </label>
  );
}

export default function Checkout() {
  const { cart, items, loading: cartLoading, error: cartError, setFulfillmentType, refresh } = useCart();
  const { user, refresh: refreshUser } = useAuth();
  const needsEmailConfirm = user?.role === 'customer' && user.isEmailVerified === false;
  const toast = useToast();
  const navigate = useNavigate();
  const { settings, limits, loading: settingsLoading, error: settingsError, reload: reloadSettings } = useSettings();

  const [requestedType, setType] = useState('delivery');
  const [date, setDate] = useState('');
  const [slot, setSlot] = useState('');
  const [addressId, setAddressId] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [requestedPayment, setPaymentMethod] = useState(''); // '' = first enabled method
  const [notes, setNotes] = useState('');
  const [placing, setPlacing] = useState(false);
  const [formError, setFormError] = useState(null);
  const [placed, setPlaced] = useState(null); // { order, payment } for the online payment hand-off

  // Settings toggles (SPEC §17.4): fall back to whichever option is enabled.
  const deliveryOn = settings ? settings.deliveryEnabled : true;
  const pickupOn = settings ? settings.pickupEnabled : true;
  const type = !deliveryOn ? 'pickup' : !pickupOn ? 'delivery' : requestedType;
  const stripeOn = !!settings?.stripeEnabled; // hidden entirely when off
  const esewaOn = !!settings?.esewaEnabled; // hidden entirely when off
  const khaltiOn = settings ? settings.khaltiEnabled !== false : true;
  const codOn = settings ? settings.codEnabled : true;
  const enabledMethods = [stripeOn && 'Stripe', esewaOn && 'eSewa', khaltiOn && 'Khalti', codOn && 'COD'].filter(Boolean);
  const paymentMethod = enabledMethods.includes(requestedPayment) ? requestedPayment : enabledMethods[0] || 'COD';
  const windowMinutes = settings?.onlinePaymentWindowMinutes ?? settings?.esewaPaymentWindowMinutes;

  // Price the cart for the chosen fulfilment type (server is authoritative).
  useEffect(() => {
    setFulfillmentType(type);
  }, [type, setFulfillmentType]);
  useEffect(() => () => setFulfillmentType('delivery'), [setFulfillmentType]);

  const hasItems = items.length > 0;
  const cartSignature = `${cart.itemCount}-${cart.leadTimeHours}`;
  const slots = useApi(() => ordersApi.slots(type), [type, cartSignature, settings?.updatedAt], { enabled: hasItems && !!settings, refetchOnFocus: true });
  const addresses = useApi(() => authApi.addresses(), [settings?.updatedAt], { refetchOnFocus: true });
  const addressList = addresses.data?.addresses || [];

  // Derived selections — fall back to the server's earliest available slot / default address.
  const dates = slots.data?.dates || [];
  const earliest = slots.data?.earliestAvailable;
  const chosenDate = dates.find((d) => d.date === date && d.available) ? date : earliest?.date || '';
  const dateObj = dates.find((d) => d.date === chosenDate);
  const chosenSlot = dateObj?.slots.find((s) => s.timeSlot === slot && s.available)
    ? slot
    : chosenDate === earliest?.date
      ? earliest?.timeSlot
      : dateObj?.slots.find((s) => s.available)?.timeSlot || '';
  // `serviceable: false` (contract §4.9) = saved city no longer in settings.serviceableCities.
  const usable = addressList.filter((a) => a.serviceable !== false);
  const chosenAddress = usable.find((a) => a._id === addressId) || usable.find((a) => a.isDefault) || usable[0] || null;

  const pricing = cart.pricing;
  const minDelivery = settings?.minDeliveryOrder ?? 0;
  const belowMinimum = !!settings && type === 'delivery' && pricing.taxableAmount < minDelivery;
  const notesMax = limits?.orderNotesMax;
  const maxAddresses = limits?.maxAddresses;

  if (placed?.payment?.method === 'Stripe') return <StripeRedirect payment={placed.payment} order={placed.order} />;
  if (placed?.payment?.method === 'Khalti') return <KhaltiRedirect payment={placed.payment} order={placed.order} />;
  if (placed) return <EsewaRedirectForm payment={placed.payment} order={placed.order} />;

  // No numeric fallbacks: wait for settings, and show Retry if they can't be loaded (SPEC §17.2).
  if (settingsLoading) {
    return (
      <div className="container-page py-12">
        <LoadingBlock lines={6} />
      </div>
    );
  }
  if (!settings) {
    return (
      <div className="container-page py-10">
        <ErrorState title="We couldn’t load checkout options" error={settingsError} onRetry={reloadSettings} />
      </div>
    );
  }

  if (cartLoading && !hasItems) {
    return (
      <div className="container-page py-12">
        <LoadingBlock lines={6} />
      </div>
    );
  }
  if (cartError && !hasItems) {
    return (
      <div className="container-page py-10">
        <ErrorState title="We couldn’t load your bag" error={cartError} onRetry={() => refresh().catch(() => {})} />
      </div>
    );
  }
  if (!hasItems) {
    return (
      <div className="container-page py-10">
        <EmptyState icon={ShoppingBag} title="Nothing to check out" description="Your bag is empty. Add a few bakes and come back." action={<Button to="/shop">Browse the bakery</Button>} />
      </div>
    );
  }

  const addAddress = async (values) => {
    const res = await authApi.addAddress(values);
    addresses.setData(res.data);
    const created = res.data.addresses[res.data.addresses.length - 1];
    if (created) setAddressId(created._id);
    setAddOpen(false);
    toast.success('Address saved');
  };

  const place = async () => {
    setFormError(null);
    if (!chosenDate || !chosenSlot) return setFormError('Please choose a date and time slot.');
    if (type === 'delivery' && !chosenAddress) return setFormError('Please add a delivery address.');
    if (belowMinimum) {
      return setFormError(`Delivery orders need at least ${formatNPR(minDelivery)} of goods.${pickupOn ? ' Choose pickup or add more items.' : ' Add more items.'}`);
    }

    const body = { fulfillmentType: type, scheduledDate: chosenDate, timeSlot: chosenSlot, paymentMethod };
    if (type === 'delivery') body.addressId = chosenAddress._id;
    if (notes.trim()) body.notes = notes.trim();

    setPlacing(true);
    try {
      const res = await ordersApi.place(body);
      const { order, payment: pay } = res.data;
      refresh().catch(() => {}); // server cleared the cart
      if (order.paymentMethod === 'Stripe') {
        // As Khalti: null paymentUrl → "unavailable" panel (order is kept).
        setPlaced({ order, payment: { ...(pay || {}), method: 'Stripe', paymentUrl: pay?.paymentUrl || null } });
      } else if (order.paymentMethod === 'Khalti') {
        // Khalti: navigate to payment.paymentUrl; null → "Khalti unavailable" panel (order is kept).
        setPlaced({ order, payment: { method: 'Khalti', ...(pay || {}), paymentUrl: pay?.paymentUrl || null } });
      } else if (order.paymentMethod === 'eSewa' && pay) {
        setPlaced({ order, payment: pay }); // gateway probe, then the auto-submitting hidden form
      } else {
        toast.success('Order placed — thank you!');
        navigate(`/order-confirmation/${order._id}`, { replace: true });
      }
    } catch (err) {
      setPlacing(false);
      switch (err.code) {
        case 'CART_CHANGED':
          await refresh().catch(() => {});
          setFormError('Some items in your bag are no longer available and were removed. Please review your order.');
          break;
        case 'SLOT_UNAVAILABLE':
        case 'LEAD_TIME_VIOLATION':
        case 'DATE_OUT_OF_RANGE':
          slots.reload();
          setFormError(`${err.message} Please pick another slot.`);
          break;
        case 'INSUFFICIENT_STOCK': {
          const lines = err.details?.map((d) => `${d.name}: ${d.available} available`).join('; ');
          setFormError(`${err.message}${lines ? ` — ${lines}` : ''}`);
          await refresh().catch(() => {});
          break;
        }
        case 'EMAIL_NOT_VERIFIED':
          await refreshUser().catch(() => {}); // shows the confirm-email panel
          setFormError(err.message);
          break;
        case 'FULFILLMENT_UNAVAILABLE':
        case 'PAYMENT_METHOD_UNAVAILABLE':
        case 'CITY_NOT_SERVICEABLE':
          // Store settings changed while the page was open — refetch so the toggles/cities update.
          reloadSettings();
          addresses.reload();
          setFormError(err.message);
          break;
        default:
          if (err.code?.startsWith('COUPON_')) await refresh().catch(() => {});
          setFormError(err.message);
      }
    }
  };

  return (
    <div className="container-page py-10">
      <p className="eyebrow">Checkout</p>
      <h1 className="mt-2 mb-8 text-4xl font-semibold">Almost out of the oven</h1>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <Step n={1} title="How would you like it?">
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Fulfilment type">
              <ChoiceCard
                name="fulfillment"
                value="delivery"
                checked={type === 'delivery'}
                onChange={() => setType('delivery')}
                disabled={!deliveryOn}
                icon={Truck}
                title="Local delivery"
                description={
                  deliveryOn
                    ? `${listLabel(settings.serviceableCities)} · ${settings.deliveryFee > 0 ? formatNPR(settings.deliveryFee) : 'Free'}${
                        settings.deliveryFee > 0 && settings.freeDeliveryThreshold !== null ? `, free over ${formatNPR(settings.freeDeliveryThreshold)}` : ''
                      }`
                    : 'Not available right now'
                }
              />
              <ChoiceCard
                name="fulfillment"
                value="pickup"
                checked={type === 'pickup'}
                onChange={() => setType('pickup')}
                disabled={!pickupOn}
                icon={Store}
                title="Pickup"
                description={pickupOn ? `Free · ${settings.pickupAddress}` : 'Not available right now'}
              />
            </div>
            {belowMinimum && (
              <p className="mt-4 flex items-start gap-2 rounded-xl bg-honey-light px-3 py-2.5 text-sm text-[#7a4f0f]">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                Delivery needs a minimum of {formatNPR(minDelivery)} (after discount). Add {formatNPR(minDelivery - pricing.taxableAmount)} more{pickupOn ? ' or choose pickup' : ''}.
              </p>
            )}
          </Step>

          <Step n={2} title={type === 'delivery' ? 'Delivery date & time' : 'Pickup date & time'} icon={CalendarDays}>
            {slots.error ? (
              <ErrorState error={slots.error} onRetry={slots.reload} title="Couldn’t load time slots" />
            ) : slots.loading && !slots.data ? (
              <div className="space-y-3">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : (
              <>
                {slots.data?.leadTimeHours > settings.minPrepHours && (
                  <p className="mb-4 text-sm text-muted">
                    Your bag needs <strong className="text-ink">{slots.data.leadTimeHours}h</strong> notice, so earlier slots are unavailable.
                  </p>
                )}
                <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2" role="radiogroup" aria-label="Date">
                  {dates.map((d) => {
                    const selected = d.date === chosenDate;
                    return (
                      <button
                        key={d.date}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={!d.available}
                        onClick={() => {
                          setDate(d.date);
                          setSlot('');
                        }}
                        className={`flex w-[72px] shrink-0 flex-col items-center rounded-2xl border px-2 py-2.5 text-center transition disabled:cursor-not-allowed disabled:opacity-40 ${selected ? 'border-ink bg-ink text-cream' : 'border-line bg-white hover:border-ink/40'}`}
                      >
                        <span className="text-[11px] font-semibold uppercase">{formatScheduledDate(d.date, { weekday: 'short', day: undefined, month: undefined })}</span>
                        <span className="font-display text-2xl leading-tight font-semibold">{Number(d.date.slice(8))}</span>
                        <span className="text-[11px]">{formatScheduledDate(d.date, { weekday: undefined, day: undefined, month: 'short' })}</span>
                      </button>
                    );
                  })}
                </div>
                {!earliest && <p className="mt-2 text-sm text-danger">No slots are available in the next {settings.bookingWindowDays} days. Please contact the bakery.</p>}
                {dateObj && (
                  <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Time slot">
                    {dateObj.slots.map((s) => {
                      const selected = s.timeSlot === chosenSlot;
                      return (
                        <button
                          key={s.timeSlot}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={!s.available}
                          onClick={() => {
                            setDate(chosenDate);
                            setSlot(s.timeSlot);
                          }}
                          className={`rounded-xl border px-3 py-2.5 text-left text-sm transition disabled:cursor-not-allowed disabled:bg-cream-dark disabled:opacity-60 ${selected ? 'border-terracotta bg-terracotta-light ring-1 ring-terracotta' : 'border-line bg-white hover:border-terracotta/40'}`}
                        >
                          <span className="block font-semibold">{formatSlot(s.timeSlot)}</span>
                          <span className="block text-xs text-muted">
                            {s.available ? (s.remaining != null ? `${s.remaining} left` : 'Available') : REASON[s.reason] || 'Unavailable'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </Step>

          {type === 'delivery' ? (
            <Step n={3} title="Delivery address" icon={MapPin}>
              {addresses.loading ? (
                <LoadingBlock lines={3} />
              ) : addresses.error ? (
                <ErrorState error={addresses.error} onRetry={addresses.reload} />
              ) : (
                <>
                  {addressList.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-line p-5">
                      <p className="mb-4 text-sm text-muted">Add where we should deliver your bakes.</p>
                      <AddressForm defaultName={user?.name} defaultPhone={user?.phone} onSubmit={addAddress} submitLabel="Save & use this address" showDefault={false} />
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Saved addresses">
                      {addressList.map((a) => (
                        <label key={a._id} className={a.serviceable === false ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}>
                          <input type="radio" name="address" checked={chosenAddress?._id === a._id} onChange={() => setAddressId(a._id)} disabled={a.serviceable === false} className="peer sr-only" />
                          <span className="flex h-full flex-col rounded-2xl border border-line bg-white p-4 text-sm transition peer-checked:border-terracotta peer-checked:ring-1 peer-checked:ring-terracotta peer-focus-visible:ring-2 peer-focus-visible:ring-terracotta">
                            <span className="flex items-center justify-between font-semibold">
                              {a.label}
                              {chosenAddress?._id === a._id && <Check className="size-4 text-terracotta" aria-hidden />}
                            </span>
                            <span className="mt-1 text-ink-soft">{a.fullName} · {a.phone}</span>
                            <span className="text-muted">
                              {a.street}, {a.area}, {a.city}
                              {a.landmark ? ` (${a.landmark})` : ''}
                            </span>
                            {a.serviceable === false && (
                              <span className="mt-2 text-xs font-medium text-danger">We don’t deliver to {a.city} right now</span>
                            )}
                          </span>
                        </label>
                      ))}
                      {maxAddresses && addressList.length < maxAddresses && (
                        <button type="button" onClick={() => setAddOpen(true)} className="flex min-h-28 items-center justify-center gap-2 rounded-2xl border border-dashed border-line text-sm font-semibold text-terracotta-deep hover:border-terracotta hover:bg-white">
                          <Plus className="size-4" /> Add a new address
                        </button>
                      )}
                    </div>
                  )}
                  {addressList.length > 0 && usable.length === 0 && (
                    <p className="mt-3 text-sm text-danger">
                      None of your saved addresses are in our delivery area ({listLabel(settings.serviceableCities)}).{pickupOn ? ' Add a new address or choose pickup.' : ' Add a new address.'}
                    </p>
                  )}
                </>
              )}
            </Step>
          ) : (
            <Step n={3} title="Pickup location" icon={Store}>
              <p className="text-sm text-ink-soft">{settings.pickupAddress}</p>
              {settings.storeHoursText && <p className="mt-1 text-xs text-muted">{settings.storeHoursText}</p>}
              <p className="mt-1 text-xs text-muted">Show your order number at the counter. We’ll hold your order until closing on the chosen day.</p>
            </Step>
          )}

          <Step n={4} title="Payment" icon={Wallet}>
            <div className={`grid gap-3 ${stripeOn !== esewaOn ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`} role="radiogroup" aria-label="Payment method">
              {stripeOn && (
                <ChoiceCard
                  name="payment"
                  value="Stripe"
                  checked={paymentMethod === 'Stripe'}
                  onChange={() => setPaymentMethod('Stripe')}
                  icon={CreditCard}
                  title="Pay by card"
                  badge={settings.stripeTestMode ? 'Test mode' : null}
                  description={`Visa, Mastercard and more, on Stripe’s secure page.${settings.stripeTestMode ? ' No real money is charged.' : ''}`}
                />
              )}
              {esewaOn && (
                <ChoiceCard name="payment" value="eSewa" checked={paymentMethod === 'eSewa'} onChange={() => setPaymentMethod('eSewa')} icon={Wallet} title="Pay with eSewa" description={`You’ll be redirected to eSewa to pay securely${windowMinutes ? ` (within ${windowMinutes} minutes)` : ''}.`} />
              )}
              <ChoiceCard name="payment" value="Khalti" checked={paymentMethod === 'Khalti'} onChange={() => setPaymentMethod('Khalti')} disabled={!khaltiOn} icon={Smartphone} title="Pay with Khalti" description={khaltiOn ? `You’ll be redirected to Khalti to pay securely${windowMinutes ? ` (within ${windowMinutes} minutes)` : ''}.` : 'Not available right now'} />
              <ChoiceCard name="payment" value="COD" checked={paymentMethod === 'COD'} onChange={() => setPaymentMethod('COD')} disabled={!codOn} icon={Banknote} title={type === 'pickup' ? 'Pay at pickup' : 'Cash on delivery'} description={codOn ? 'Pay in cash when you receive your order.' : 'Not available right now'} />
            </div>
            <div className="mt-5">
              <label htmlFor="order-notes" className="label">
                Notes for the bakery (optional)
              </label>
              <textarea id="order-notes" className="input min-h-20" maxLength={notesMax} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Please call before delivery" />
              <p className="mt-1 text-right text-xs text-muted tabular-nums">
                {notes.length}
                {notesMax ? `/${notesMax}` : ''}
              </p>
            </div>
          </Step>
        </div>

        <aside className="card space-y-5 p-6 lg:sticky lg:top-28" aria-label="Order summary">
          <h2 className="text-2xl font-semibold">Your order</h2>
          <ul className="max-h-72 space-y-3 overflow-y-auto pr-1">
            {items.map((item) => (
              <li key={lineKey(item)} className="flex gap-3 text-sm">
                <span className="relative shrink-0">
                  <img src={item.product?.primaryImage} alt="" className="size-14 rounded-xl object-cover" />
                  <span className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-ink text-[11px] font-bold text-cream">{item.quantity}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{item.product?.name}</span>
                  <span className="block truncate text-xs text-muted">{lineOptions(item).join(' · ')}</span>
                  {item.inscription && (
                    <span className="mt-0.5 flex items-center gap-1 truncate text-xs text-terracotta-deep italic">
                      <PenLine className="size-3" aria-hidden />“{item.inscription}”
                    </span>
                  )}
                </span>
                <span className="font-semibold tabular-nums">{formatNPR(item.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <CouponForm />
          <PriceBreakdown pricing={pricing} couponCode={cart.coupon?.code} />
          {chosenDate && chosenSlot && (
            <p className="rounded-xl bg-cream px-3 py-2.5 text-sm">
              <span className="font-semibold">{type === 'delivery' ? 'Delivery' : 'Pickup'}:</span> {formatScheduledDate(chosenDate)}, {formatSlot(chosenSlot)}
            </p>
          )}
          {formError && (
            <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger-light px-3 py-2.5 text-sm text-danger">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {formError}
            </p>
          )}
          {needsEmailConfirm && <ConfirmEmailPanel />}
          <Button size="lg" className="w-full" onClick={place} loading={placing} disabled={needsEmailConfirm || belowMinimum || !chosenSlot || (type === 'delivery' && !chosenAddress)}>
            {paymentMethod === 'COD' ? `Place order · ${formatNPR(pricing.total)}` : `Pay ${formatNPR(pricing.total)} ${paymentMethod === 'Stripe' ? 'by card' : `with ${paymentMethod}`}`}
          </Button>
          <p className="text-center text-xs text-muted">
            By placing your order you agree to our freshness & cancellation policy:{' '}
            {settings.customerCancellableStatuses?.length
              ? `orders can be cancelled online while ${settings.customerCancellableStatuses.map((st) => st.toLowerCase()).join(' or ')}.`
              : 'orders can’t be cancelled online once placed — please contact the bakery.'}
          </p>
        </aside>
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="New delivery address" size="lg">
        <AddressForm defaultName={user?.name} defaultPhone={user?.phone} onSubmit={addAddress} onCancel={() => setAddOpen(false)} />
      </Modal>
    </div>
  );
}
