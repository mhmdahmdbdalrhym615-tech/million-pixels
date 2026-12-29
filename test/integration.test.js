'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const PORT = 31847;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_PASSWORD = 'ci-admin-password-only-for-tests';
const SESSION_SECRET = 'ci-session-secret-that-is-at-least-thirty-two-characters-long';

let server;

async function request(path, { method = 'GET', body, headers = {}, cookie } = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
  if (cookie) requestHeaders.Cookie = cookie;
  if (method !== 'GET') requestHeaders.Origin = BASE;
  const response = await fetch(BASE + path, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { response, data: await response.json().catch(() => ({})) };
}

test.before(async () => {
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error('TEST_DATABASE_URL is required for PostgreSQL integration tests.');
  }

  server = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(PORT),
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      PGSSLMODE: 'disable',
      NODE_ENV: 'production',
      ADMIN_PASSWORD,
      SESSION_SECRET
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let output = '';
  server.stdout.on('data', chunk => { output += chunk.toString(); });
  server.stderr.on('data', chunk => { output += chunk.toString(); });

  let ready = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    if (server.exitCode !== null) {
      throw new Error(`Application exited before becoming ready. Output: ${output}`);
    }
    try {
      const response = await fetch(BASE + '/api/ready');
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {}
    await delay(500);
  }

  if (!ready) {
    server.kill('SIGTERM');
    throw new Error(`Application did not become ready. Output: ${output}`);
  }
});

test.after(async () => {
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    await Promise.race([
      new Promise(resolve => server.once('exit', resolve)),
      delay(5000)
    ]);
    if (server.exitCode === null) server.kill('SIGKILL');
  }
});

test('database readiness reports healthy after schema initialization', async () => {
  const { response, data } = await request('/api/ready');
  assert.equal(response.status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.databaseConfigured, true);
});

test('request endpoint requires an idempotency key', async () => {
  const { response, data } = await request('/api/requests', {
    method: 'POST',
    body: {
      businessName: 'CI Example',
      contactName: 'CI Contact',
      email: 'ci@example.com',
      websiteUrl: 'https://example.com',
      x: 0, y: 0, width: 25, height: 25,
      consent: true
    }
  });
  assert.equal(response.status, 400);
  assert.match(data.error, /معرّف/);
});

test('concurrent retries persist one request and return the same ID', async () => {
  const payload = {
    businessName: 'CI Example',
    contactName: 'CI Contact',
    email: 'ci@example.com',
    websiteUrl: 'https://example.com',
    message: 'PostgreSQL integration test',
    x: 100, y: 125, width: 25, height: 25,
    consent: true
  };
  const key = '123e4567-e89b-42d3-a456-426614174000';
  const headers = { 'Idempotency-Key': key };
  const results = await Promise.all([
    request('/api/requests', { method: 'POST', body: payload, headers }),
    request('/api/requests', { method: 'POST', body: payload, headers })
  ]);

  for (const result of results) assert.ok([200, 201].includes(result.response.status));
  assert.equal(results[0].data.requestId, results[1].data.requestId);
  assert.equal(results.filter(x => x.response.status === 201).length, 1);
  assert.equal(results.filter(x => x.data.duplicate === true).length, 1);

  const changed = await request('/api/requests', {
    method: 'POST',
    body: { ...payload, businessName: 'Changed Name' },
    headers
  });
  assert.equal(changed.response.status, 409);
});

test('admin can review and publish an inquiry; published inventory blocks overlap', async () => {
  const login = await request('/api/admin/login', {
    method: 'POST',
    body: { password: ADMIN_PASSWORD }
  });
  assert.equal(login.response.status, 200);
  const rawCookie = login.response.headers.get('set-cookie');
  assert.ok(rawCookie, 'login should issue an HttpOnly session cookie');
  const cookie = rawCookie.split(';', 1)[0];

  const listed = await request('/api/admin/requests?status=all', { cookie });
  assert.equal(listed.response.status, 200);
  assert.equal(listed.data.requests.length, 1);
  const requestId = listed.data.requests[0].id;

  const approval = await request(`/api/admin/requests/${requestId}/approve`, {
    method: 'POST',
    cookie,
    body: { imageUrl: 'https://example.com/ad.png', altText: 'CI advertisement' }
  });
  assert.equal(approval.response.status, 200);
  assert.equal(approval.data.status, 'approved');

  const ads = await request('/api/ads');
  assert.equal(ads.response.status, 200);
  assert.equal(ads.data.ads.length, 1);
  assert.equal(Number(ads.data.ads[0].x), 100);
  assert.equal(Number(ads.data.ads[0].y), 125);

  const overlapping = await request('/api/requests', {
    method: 'POST',
    headers: { 'Idempotency-Key': '123e4567-e89b-42d3-a456-426614174001' },
    body: {
      businessName: 'Overlapping Example',
      contactName: 'Second Contact',
      email: 'second@example.com',
      websiteUrl: 'https://second.example.com',
      x: 110, y: 130, width: 25, height: 25,
      consent: true
    }
  });
  assert.equal(overlapping.response.status, 409);
});
