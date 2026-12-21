import Product from '../models/Product.js';

/** Aggregate quantities per product: [{ product, name, quantity }] */
export function aggregateByProduct(items) {
  const map = new Map();
  for (const it of items) {
    const id = String(it.product?._id ?? it.product);
    const cur = map.get(id) || { product: id, name: it.name, quantity: 0 };
    cur.quantity += it.quantity;
    map.set(id, cur);
  }
  return [...map.values()];
}

export async function restock(aggregated) {
  await Promise.all(
    aggregated.map((a) => Product.updateOne({ _id: a.product }, { $inc: { stock: a.quantity, soldCount: -a.quantity } })),
  );
}

/**
 * Atomic per-product decrement with compensating rollback (no transactions — standalone MongoDB).
 * @returns {{ ok: true } | { ok: false, failures: Array<{productId,name,requested,available}> }}
 */
export async function decrementStock(items) {
  const aggregated = aggregateByProduct(items);
  const done = [];
  for (const a of aggregated) {
    // eslint-disable-next-line no-await-in-loop
    const updated = await Product.findOneAndUpdate(
      { _id: a.product, isActive: true, stock: { $gte: a.quantity } },
      { $inc: { stock: -a.quantity, soldCount: a.quantity } },
      { returnDocument: 'after' },
    );
    if (!updated) {
      // eslint-disable-next-line no-await-in-loop
      await restock(done);
      // eslint-disable-next-line no-await-in-loop
      const current = await Product.findById(a.product).select('stock name isActive').lean();
      return {
        ok: false,
        failures: [
          {
            productId: a.product,
            name: current?.name || a.name,
            requested: a.quantity,
            available: current && current.isActive ? current.stock : 0,
          },
        ],
      };
    }
    done.push(a);
  }
  return { ok: true };
}

/** Non-mutating availability check (eSewa placement / initiate). Returns failures list. */
export async function checkAvailability(items) {
  const aggregated = aggregateByProduct(items);
  const products = await Product.find({ _id: { $in: aggregated.map((a) => a.product) } }).select('stock name isActive').lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const failures = [];
  for (const a of aggregated) {
    const p = byId.get(a.product);
    const available = p && p.isActive ? p.stock : 0;
    if (available < a.quantity) failures.push({ productId: a.product, name: p?.name || a.name, requested: a.quantity, available });
  }
  return failures;
}
