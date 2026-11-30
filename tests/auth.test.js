const { startDb, stopDb, registerBusiness, auth, request } = require('./helpers');
const app = require('../src/app');
const jwt = require('jsonwebtoken');

beforeAll(startDb);
afterAll(stopDb);

describe('registration & login', () => {
  test('register creates business + admin and sets an HttpOnly refresh cookie', async () => {
    const res = await request(app).post('/api/auth/register').send({ businessName: 'Acme', name: 'Ann', email: 'ann@acme.com', password: 'Password@123' });
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('ADMIN');
    expect(res.body.data.user.password).toBeUndefined();
    expect(res.headers['set-cookie'].join(';')).toMatch(/refreshToken=.*HttpOnly/i);
  });

  test('rejects duplicate email and weak password', async () => {
    const dup = await request(app).post('/api/auth/register').send({ businessName: 'Acme2', name: 'Ann', email: 'ann@acme.com', password: 'Password@123' });
    expect(dup.status).toBe(409);
    const weak = await request(app).post('/api/auth/register').send({ businessName: 'X', name: 'Y', email: 'y@x.com', password: '123' });
    expect(weak.status).toBe(422);
    expect(weak.body.details[0].field).toBe('password');
  });

  test('password is hashed in the database', async () => {
    const User = require('../src/models/User');
    const u = await User.findOne({ email: 'ann@acme.com' }).select('+password');
    expect(u.password).not.toBe('Password@123');
    expect(u.password).toMatch(/^\$2[aby]\$/);
  });

  test('login success and wrong password', async () => {
    const ok = await request(app).post('/api/auth/login').send({ email: 'ann@acme.com', password: 'Password@123' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.accessToken).toBeTruthy();
    const bad = await request(app).post('/api/auth/login').send({ email: 'ann@acme.com', password: 'wrongpass1' });
    expect(bad.status).toBe(401);
  });
});

describe('tokens', () => {
  test('protected route needs a token; invalid and expired tokens are handled', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    const invalid = await request(app).get('/api/auth/me').set(auth('garbage'));
    expect(invalid.status).toBe(401);
    expect(invalid.body.details.code).toBe('TOKEN_INVALID');

    const b = await registerBusiness(app);
    const expired = jwt.sign({ id: b.user._id }, 'test-access-secret', { expiresIn: -10 });
    const res = await request(app).get('/api/auth/me').set(auth(expired));
    expect(res.status).toBe(401);
    expect(res.body.details.code).toBe('TOKEN_EXPIRED');
  });

  // pulls "refreshToken=xxxx" out of a response's Set-Cookie header
  const cookieOf = (res) => res.headers['set-cookie'].find((c) => c.startsWith('refreshToken=')).split(';')[0];

  test('refresh rotates the token; reusing the old one fails; logout revokes', async () => {
    const login = await request(app).post('/api/auth/login').send({ email: 'ann@acme.com', password: 'Password@123' });
    const oldCookie = cookieOf(login);

    const r1 = await request(app).post('/api/auth/refresh').set('Cookie', oldCookie);
    expect(r1.status).toBe(200);
    expect(r1.body.data.accessToken).toBeTruthy();
    const newCookie = cookieOf(r1);
    expect(newCookie).not.toBe(oldCookie);

    // replay the OLD token (like a thief would)
    const replay = await request(app).post('/api/auth/refresh').set('Cookie', oldCookie);
    expect(replay.status).toBe(401);

    // the new token still works until we log out
    const out = await request(app).post('/api/auth/logout').set('Cookie', newCookie);
    expect(out.status).toBe(200);
    const after = await request(app).post('/api/auth/refresh').set('Cookie', newCookie);
    expect(after.status).toBe(401);
  });

  test('change password revokes old password and forgot-password answers generically', async () => {
    const b = await registerBusiness(app);
    const wrong = await request(app).put('/api/auth/change-password').set(auth(b.token)).send({ currentPassword: 'nope12345', newPassword: 'NewPassword@1' });
    expect(wrong.status).toBe(400);
    const ok = await request(app).put('/api/auth/change-password').set(auth(b.token)).send({ currentPassword: b.password, newPassword: 'NewPassword@1' });
    expect(ok.status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: b.email, password: b.password })).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: b.email, password: 'NewPassword@1' })).status).toBe(200);

    const known = await request(app).post('/api/auth/forgot-password').send({ email: b.email });
    const unknown = await request(app).post('/api/auth/forgot-password').send({ email: 'nobody@nowhere.com' });
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(known.body.message).toBe(unknown.body.message);
  });

  test('password reset flow with a valid token', async () => {
    const crypto = require('crypto');
    const User = require('../src/models/User');
    const b = await registerBusiness(app);
    const raw = 'a'.repeat(64);
    await User.updateOne({ email: b.email }, { passwordResetToken: crypto.createHash('sha256').update(raw).digest('hex'), passwordResetExpires: new Date(Date.now() + 60000) });
    const res = await request(app).post(`/api/auth/reset-password/${raw}`).send({ password: 'Brand@New123' });
    expect(res.status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: b.email, password: 'Brand@New123' })).status).toBe(200);
    expect((await request(app).post(`/api/auth/reset-password/${raw}`).send({ password: 'Another@123' })).status).toBe(400);
  });
});

describe('error handling', () => {
  test('unknown route returns JSON 404; bad ObjectId returns 400', async () => {
    const nf = await request(app).get('/api/nope');
    expect(nf.status).toBe(404);
    expect(nf.body.success).toBe(false);
    const b = await registerBusiness(app);
    const bad = await request(app).get('/api/products/not-an-id').set(auth(b.token));
    expect(bad.status).toBe(400);
  });
});
