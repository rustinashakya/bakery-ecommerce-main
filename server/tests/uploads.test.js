import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import Product from '../src/models/Product.js';
import { uploadService } from '../src/services/upload.service.js';
import { adminAgent, app, createCategory, createProduct, customerAgent, request, useTestDb } from './helpers/index.js';

useTestDb();

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64)]);
let uploadSpy;
let destroySpy;
let n = 0;
beforeEach(() => {
  uploadSpy = jest.spyOn(uploadService, 'uploadBuffer').mockImplementation(async () => {
    n += 1;
    return { url: `https://res.cloudinary.com/demo/image/upload/x${n}.png`, publicId: `bakery-products/x${n}` };
  });
  destroySpy = jest.spyOn(uploadService, 'destroy').mockResolvedValue(undefined);
});
afterEach(() => jest.restoreAllMocks());

const upload = (agent, id, files) => {
  let req = agent.post(`/api/products/${id}/images`);
  files.forEach((f) => { req = req.attach(f.field || 'images', f.buf || PNG, { filename: f.name, contentType: f.type }); });
  return req;
};

describe('product image uploads', () => {
  test('anonymous 401 / customer 403 — Cloudinary never called', async () => {
    const product = await createProduct({ images: [] });
    expect((await upload(request(app), product._id, [{ name: 'a.png', type: 'image/png' }])).status).toBe(401);
    const { agent } = await customerAgent();
    expect((await upload(agent, product._id, [{ name: 'a.png', type: 'image/png' }])).status).toBe(403);
    expect(uploadSpy).not.toHaveBeenCalled();
  });

  test('admin uploads 2 PNG/JPEG → 201, images appended, folder bakery-products', async () => {
    const product = await createProduct({ images: [] });
    const { agent } = await adminAgent();
    const res = await upload(agent, product._id, [{ name: 'a.png', type: 'image/png' }, { name: 'b.jpg', type: 'image/jpeg' }]);
    expect(res.status).toBe(201);
    expect(res.body.data.product.images).toHaveLength(2);
    expect(uploadSpy).toHaveBeenCalledWith(expect.any(Buffer), 'bakery-products');
  });

  test.each([
    ['text/plain', 'a.txt'],
    ['image/gif', 'a.gif'],
    ['image/svg+xml', 'a.svg'],
    ['application/pdf', 'a.pdf'],
    ['image/png', 'evil.html'], // image MIME but wrong extension
  ])('bad MIME/ext %s (%s) → 415 UNSUPPORTED_FILE_TYPE, nothing uploaded', async (type, name) => {
    const product = await createProduct({ images: [] });
    const { agent } = await adminAgent();
    const res = await upload(agent, product._id, [{ name, type }]);
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect(uploadSpy).not.toHaveBeenCalled();
  });

  test('> 5 MB → 413 FILE_TOO_LARGE', async () => {
    const product = await createProduct({ images: [] });
    const { agent } = await adminAgent();
    const big = Buffer.alloc(5 * 1024 * 1024 + 1);
    const res = await upload(agent, product._id, [{ name: 'big.png', type: 'image/png', buf: big }]);
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
    expect(uploadSpy).not.toHaveBeenCalled();
  });

  test('no files → 400 NO_FILES; wrong field → 400 TOO_MANY_FILES; > 8 total → 400 IMAGE_LIMIT before upload', async () => {
    const product = await createProduct({ images: Array.from({ length: 7 }, (_, i) => ({ url: `https://x/${i}.jpg`, publicId: '' })) });
    const { agent } = await adminAgent();
    const none = await agent.post(`/api/products/${product._id}/images`).field('alt', 'x');
    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe('NO_FILES');
    const wrongField = await upload(agent, product._id, [{ field: 'photo', name: 'a.png', type: 'image/png' }]);
    expect(wrongField.status).toBe(400);
    expect(wrongField.body.error.code).toBe('TOO_MANY_FILES');
    const over = await upload(agent, product._id, [{ name: 'a.png', type: 'image/png' }, { name: 'b.png', type: 'image/png' }]);
    expect(over.status).toBe(400);
    expect(over.body.error.code).toBe('IMAGE_LIMIT');
    expect(uploadSpy).not.toHaveBeenCalled();
  });

  test('Cloudinary failure → 502 UPLOAD_FAILED and partial uploads cleaned up', async () => {
    const { default: AppError } = await import('../src/utils/AppError.js');
    uploadSpy.mockResolvedValueOnce({ url: 'https://x/ok.png', publicId: 'bakery-products/ok' })
      .mockRejectedValueOnce(new AppError(502, 'UPLOAD_FAILED', 'fail'));
    const product = await createProduct({ images: [] });
    const { agent } = await adminAgent();
    const res = await upload(agent, product._id, [{ name: 'a.png', type: 'image/png' }, { name: 'b.png', type: 'image/png' }]);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('UPLOAD_FAILED');
    expect(destroySpy).toHaveBeenCalledWith('bakery-products/ok');
    expect((await Product.findById(product._id)).images).toHaveLength(0);
  });

  test('removing an image and deleting a product destroy Cloudinary assets', async () => {
    const product = await createProduct({ images: [{ url: 'https://x/1.png', publicId: 'bakery-products/one' }, { url: 'https://x/2.png', publicId: 'bakery-products/two' }] });
    const { agent } = await adminAgent();
    const r = await agent.delete(`/api/products/${product._id}/images/${product.images[0]._id}`);
    expect(r.status).toBe(200);
    expect(destroySpy).toHaveBeenCalledWith('bakery-products/one');
    expect((await agent.delete(`/api/products/${product._id}`)).status).toBe(200);
    expect(destroySpy).toHaveBeenCalledWith('bakery-products/two');
  });
});

describe('category image upload', () => {
  test('customer 403; admin single image → 200 in bakery-products/categories; bad type 415', async () => {
    const cat = await createCategory();
    const { agent: cust } = await customerAgent();
    expect((await cust.put(`/api/categories/${cat._id}/image`).attach('image', PNG, { filename: 'a.png', contentType: 'image/png' })).status).toBe(403);
    const { agent } = await adminAgent();
    const ok = await agent.put(`/api/categories/${cat._id}/image`).attach('image', PNG, { filename: 'a.png', contentType: 'image/png' });
    expect(ok.status).toBe(200);
    expect(uploadSpy).toHaveBeenCalledWith(expect.any(Buffer), 'bakery-products/categories');
    const bad = await agent.put(`/api/categories/${cat._id}/image`).attach('image', PNG, { filename: 'a.exe', contentType: 'application/octet-stream' });
    expect(bad.status).toBe(415);
  });
});

describe('regression — magic-byte sniffing', () => {
  const JPEG = Buffer.concat([Buffer.from('ffd8ffe000104a464946', 'hex'), Buffer.alloc(64)]);
  const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(64)]);

  test.each([
    ['plain text as image/jpeg', Buffer.from('this is not an image, just text pretending'), 'x.jpg', 'image/jpeg'],
    ['HTML as image/png', Buffer.from('<html><script>alert(1)</script></html>'), 'x.png', 'image/png'],
    ['GIF bytes as image/webp', Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(32)]), 'x.webp', 'image/webp'],
    ['tiny file', Buffer.from([0xff, 0xd8]), 'x.jpg', 'image/jpeg'],
  ])('%s → 415, Cloudinary not called', async (_n, buf, name, type) => {
    const product = await createProduct({ images: [] });
    const { agent } = await adminAgent();
    const res = await upload(agent, product._id, [{ name, type, buf }]);
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect(uploadSpy).not.toHaveBeenCalled();
  });

  test('one bad file in a batch rejects the whole batch before upload', async () => {
    const product = await createProduct({ images: [] });
    const { agent } = await adminAgent();
    const res = await upload(agent, product._id, [{ name: 'a.jpg', type: 'image/jpeg', buf: JPEG }, { name: 'b.jpg', type: 'image/jpeg', buf: Buffer.from('nope nope nope nope') }]);
    expect(res.status).toBe(415);
    expect(uploadSpy).not.toHaveBeenCalled();
  });

  test('real JPEG / WEBP signatures accepted', async () => {
    const product = await createProduct({ images: [] });
    const { agent } = await adminAgent();
    const res = await upload(agent, product._id, [{ name: 'a.jpg', type: 'image/jpeg', buf: JPEG }, { name: 'b.webp', type: 'image/webp', buf: WEBP }]);
    expect(res.status).toBe(201);
  });

  test('category image: non-image bytes with image/jpeg → 415', async () => {
    const cat = await createCategory();
    const { agent } = await adminAgent();
    const res = await agent.put(`/api/categories/${cat._id}/image`).attach('image', Buffer.from('definitely not a jpeg file'), { filename: 'a.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(415);
    expect(uploadSpy).not.toHaveBeenCalled();
  });
});
