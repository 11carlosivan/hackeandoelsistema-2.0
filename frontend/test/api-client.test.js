import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchApi,
  getCmsSummary,
  getCmsUsers,
  getHomeFeed,
  isApiNotFound,
  resetCmsUserPassword,
  resolvePublicRoute,
  unlockCmsUser,
  updateCmsUserStatus,
} from '../lib/main-design/api.js';

describe('public API client', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('preserves HTTP status codes for public route handling', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 404,
    })));

    await expect(fetchApi('/api/v1/public/posts?page=99')).rejects.toMatchObject({
      name: 'ApiRequestError',
      status: 404,
      path: '/api/v1/public/posts?page=99',
    });

    try {
      await fetchApi('/api/v1/public/posts?page=99');
    } catch (error) {
      expect(isApiNotFound(error)).toBe(true);
    }
  });

  it('does not use the public summary as a CMS summary when the access token is missing', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const summary = await getCmsSummary(null);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(summary).toMatchObject({
      source: 'unavailable',
      counts: {},
      recentPosts: [],
    });
  });

  it('does not hide home feed API failures during production runtime', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('npm_lifecycle_event', 'start');
    vi.stubEnv('API_INTERNAL_URL', 'https://api.example.test');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 503,
    })));

    await expect(getHomeFeed()).rejects.toMatchObject({
      name: 'ApiRequestError',
      status: 503,
    });
  });

  it('keeps an empty home feed fallback only during production builds', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('npm_lifecycle_event', 'build');
    vi.stubEnv('API_INTERNAL_URL', 'https://api.example.test');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 503,
    })));

    await expect(getHomeFeed()).resolves.toMatchObject({
      source: 'fallback',
      articles: [],
      categories: [],
      summary: null,
    });
  });

  it('requests enough posts for the home archive preview', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'https://api.example.test');
    const fetchSpy = vi.fn(async (url) => {
      const requestUrl = String(url);

      if (requestUrl.includes('/api/v1/public/posts')) {
        return {
          ok: true,
          json: async () => ({ data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 1 } }),
        };
      }

      if (requestUrl.includes('/api/v1/public/categories')) {
        return {
          ok: true,
          json: async () => ({ data: [] }),
        };
      }

      return {
        ok: true,
        json: async () => ({
          data: {
            counts: { posts: 0, routes: 0, categories: 0, tags: 0 },
            latestImportRun: null,
            recentPosts: [],
          },
        }),
      };
    });

    vi.stubGlobal('fetch', fetchSpy);

    await getHomeFeed();

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.example.test/api/v1/public/posts?limit=50',
      expect.objectContaining({ cache: 'no-store' }),
    );
  });

  it('does not cache public route lookups so newly published posts open immediately', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'https://api.example.test');
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: {
          path: '/post-nuevo/',
          entityType: 'POST',
          entityId: 'post-1',
          status: 'ACTIVE',
          httpStatus: 200,
        },
      }),
    }));

    vi.stubGlobal('fetch', fetchSpy);

    await expect(resolvePublicRoute('/post-nuevo/')).resolves.toMatchObject({
      path: '/post-nuevo/',
      status: 'ACTIVE',
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.example.test/api/v1/public/route?path=%2Fpost-nuevo%2F',
      expect.objectContaining({ cache: 'no-store' }),
    );
    expect(fetchSpy.mock.calls[0][1]).not.toHaveProperty('next');
  });

  it('fails API requests with a 504 error when the timeout is reached', async () => {
    vi.useFakeTimers();
    vi.stubEnv('API_INTERNAL_URL', 'https://api.example.test');
    vi.stubGlobal('fetch', vi.fn((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const error = new Error('Aborted');
        error.name = 'AbortError';
        reject(error);
      });
    })));

    const request = expect(fetchApi('/api/v1/public/posts', { timeoutMs: 25 })).rejects.toMatchObject({
      name: 'ApiRequestError',
      status: 504,
      path: '/api/v1/public/posts',
    });

    await vi.advanceTimersByTimeAsync(25);
    await request;
  });

  it('fetches CMS users with query filters', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'https://api.example.test');
    const fetchSpy = vi.fn(async (url) => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({
        data: {
          users: [{ id: 'user-1', email: 'test@example.com', status: 'ACTIVE', isLocked: false }],
          meta: { total: 1, page: 1, limit: 30, totalPages: 1 },
          stats: { total: 1, active: 1, suspended: 0, locked: 0 },
        },
      }),
    }));
    vi.stubGlobal('fetch', fetchSpy);

    const result = await getCmsUsers('fake-token', { q: 'test', status: 'ACTIVE', role: 'ADMIN' });

    expect(result.users).toHaveLength(1);
    expect(result.users[0].email).toBe('test@example.com');
    expect(fetchSpy.mock.calls[0][0]).toContain('/api/v1/cms/users?q=test&status=ACTIVE&role=ADMIN');
  });

  it('calls unlock CMS user endpoint', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'https://api.example.test');
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ data: { user: { id: 'user-1', isLocked: false }, message: 'Unlocked' } }),
    }));
    vi.stubGlobal('fetch', fetchSpy);

    await unlockCmsUser('fake-token', 'user-1');
    expect(fetchSpy.mock.calls[0][0]).toContain('/api/v1/cms/users/user-1/unlock');
    expect(fetchSpy.mock.calls[0][1].method).toBe('POST');
  });

  it('calls update status and reset password endpoints', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'https://api.example.test');
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ data: { success: true } }),
    }));
    vi.stubGlobal('fetch', fetchSpy);

    await updateCmsUserStatus('fake-token', 'user-1', 'SUSPENDED');
    expect(fetchSpy.mock.calls[0][0]).toContain('/api/v1/cms/users/user-1/status');
    expect(fetchSpy.mock.calls[0][1].method).toBe('PATCH');

    await resetCmsUserPassword('fake-token', 'user-1', 'NewSecret123!');
    expect(fetchSpy.mock.calls[1][0]).toContain('/api/v1/cms/users/user-1/reset-password');
    expect(fetchSpy.mock.calls[1][1].method).toBe('POST');
  });
});
