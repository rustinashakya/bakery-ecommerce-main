import { TIME_ZONE } from '../config/business.js';
import Order from '../models/Order.js';
import { addDays, slotStart, todayNpt } from '../utils/time.js';

/** Slot list for a fulfilment type from the current settings (SPEC §17.1). */
export const slotsFor = (settings, type) => (type === 'pickup' ? settings.pickupSlots : settings.deliverySlots) || [];

/** Count non-cancelled orders per date|slot for a fulfilment type within [fromDate, toDate]. */
export async function slotCounts(fulfillmentType, fromDate, toDate) {
  const rows = await Order.aggregate([
    {
      $match: {
        'fulfillment.type': fulfillmentType,
        'fulfillment.scheduledDate': { $gte: fromDate, $lte: toDate },
        status: { $ne: 'Cancelled' },
      },
    },
    { $group: { _id: { d: '$fulfillment.scheduledDate', s: '$fulfillment.timeSlot' }, n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [`${r._id.d}|${r._id.s}`, r.n]));
}

/** Capacity counts match the exact slot string (old orders on removed slots don't count against new ones). */
export async function countSlot(fulfillmentType, scheduledDate, timeSlot) {
  return Order.countDocuments({
    'fulfillment.type': fulfillmentType,
    'fulfillment.scheduledDate': scheduledDate,
    'fulfillment.timeSlot': timeSlot,
    status: { $ne: 'Cancelled' },
  });
}

/**
 * Slot availability — API_CONTRACT §10.1, SPEC §7 with settings (§17.1).
 * Reasons priority: PAST > LEAD_TIME > FULL. Dates are clamped to today + settings.bookingWindowDays.
 */
export async function computeSlots({ fulfillmentType, leadTimeHours, from, days = 15, settings, now = new Date() }) {
  const today = todayNpt(now);
  const maxDate = addDays(today, settings.bookingWindowDays);
  const capacity = settings.slotCapacity;
  const start = from || today;
  const dates = [];
  for (let i = 0; i < days; i += 1) {
    const d = addDays(start, i);
    if (d > maxDate) break;
    dates.push(d);
  }
  const counts = dates.length ? await slotCounts(fulfillmentType, dates[0], dates[dates.length - 1]) : new Map();
  const earliestStart = now.getTime() + leadTimeHours * 3600 * 1000;
  let earliestAvailable = null;

  const result = dates.map((date) => {
    const slots = slotsFor(settings, fulfillmentType).map((timeSlot) => {
      const startMs = slotStart(date, timeSlot).getTime();
      const used = counts.get(`${date}|${timeSlot}`) || 0;
      let reason = null;
      if (date < today || startMs <= now.getTime()) reason = 'PAST';
      else if (startMs < earliestStart) reason = 'LEAD_TIME';
      else if (used >= capacity) reason = 'FULL';
      if (reason) return { timeSlot, available: false, reason };
      if (!earliestAvailable) earliestAvailable = { date, timeSlot };
      return { timeSlot, available: true, reason: null, remaining: capacity - used };
    });
    return { date, available: slots.some((s) => s.available), slots };
  });

  return {
    timeZone: TIME_ZONE,
    now: now.toISOString(),
    leadTimeHours,
    earliestAvailable,
    dates: result,
  };
}
