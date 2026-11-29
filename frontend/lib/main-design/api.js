import { articles as mockArticles } from './mock-data';
import {
  mapApiAuthorArchive,
  mapApiCategory,
  mapApiPostToArticle,
  mapApiProduct,
  mapApiSummary,
  mapApiTag,
  mapApiWebStory,
} from './api-adapters';

const DEFAULT_API_URL = 'http://127.0.0.1:4000';
const LOCAL_API_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const HOME_CATEGORY_SECTION_LIMIT = 21;
const HOME_CATEGORY_PREFETCH_LIMIT = 8;
const PRIORITY_HOME_CATEGORIES = [
  'OPINION',
  'POLITICA',
  'NACIONALES',
  'INTERNACIONALES',
  'ECONOMIA',
  'DEPORTES',
  'CLIMA',
  'TECNOLOGIA',
  'INVESTIGACION',
];

function normalizeCategoryName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

export class ApiRequestError extends Error {
  constructor(message, { status, path } = {}) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.path = path;
  }
}

export function isApiNotFound(error) {
  return error?.status === 404;
}

export function shouldUseApiFallback() {
  return process.env.NODE_ENV !== 'production' ||
    process.env.NEXT_PHASE === 'phase-production-build' ||
    process.env.npm_lifecycle_event === 'build';
}

export function getApiBaseUrl() {
  const configuredUrl = (
    process.env.API_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_URL
  );

  if (!configuredUrl && process.env.NODE_ENV === 'production') {
    throw new Error('Missing API base URL for production frontend');
  }

  return (configuredUrl || DEFAULT_API_URL).replace(/\/+$/g, '');
}

export async function fetchApi(path, options = {}) {
  const apiBaseUrl = getApiBaseUrl();
  const isProductionBuild = process.env.NEXT_PHASE === 'phase-production-build' ||
    process.env.npm_lifecycle_event === 'build';

  if (isProductionBuild && LOCAL_API_RE.test(apiBaseUrl) && process.env.ALLOW_LOCAL_API_DURING_BUILD !== 'true') {
    throw new ApiRequestError(`Local API fetch skipped during production build for ${path}`, {
      status: 503,
      path,
    });
  }

  const url = `${apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  const timeoutMs = options.timeoutMs ?? 10000;
  const controller = new AbortController();
  const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;
  const requestOptions = { ...options };
  const optionSignal = requestOptions.signal;
  delete requestOptions.timeoutMs;
  delete requestOptions.signal;

  if (optionSignal) {
    if (optionSignal.aborted) {
      controller.abort();
    } else {
      optionSignal.addEventListener('abort', () => controller.abort(), { once: true });
    }
  }

  const fetchOptions = {
    ...requestOptions,
    signal: controller.signal,
    headers: {
      Accept: 'application/json',
      ...options.headers,
    },
  };

  if (options.cache === 'no-store') {
    delete fetchOptions.next;
  } else {
    fetchOptions.next = options.next ?? { revalidate: 60 };
  }

  let response;

  try {
    response = await fetch(url, fetchOptions);
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new ApiRequestError(`API request timed out for ${path}`, {
        status: 504,
        path,
      });
    }

    throw error;
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }

  if (!response.ok) {
    throw new ApiRequestError(`API request failed ${response.status} for ${path}`, {
      status: response.status,
      path,
    });
  }

  return response.json();
}

export async function fetchProtectedApi(path, accessToken, options = {}) {
  if (!accessToken) {
    throw new Error(`Missing access token for ${path}`);
  }

  return fetchApi(path, {
    ...options,
    headers: {
      ...options.headers,
      Authorization: `Bearer ${accessToken}`,
    },
    cache: options.cache ?? 'no-store',
    next: options.next ?? undefined,
  });
}

function categoryPathParam(category) {
  return category.fullPath ? String(category.fullPath).replace(/^\/+|\/+$/g, '') : '';
}

function sectionArticleMapper(category) {
  const sectionCategory = category.title || category.name || category.slug;
  const sectionCategoryPath = category.fullPath || null;

  return (post, index) => ({
    ...mapApiPostToArticle(post, index),
    category: String(sectionCategory || '').toUpperCase(),
    categoryPath: sectionCategoryPath,
  });
}

async function fetchHomeCategorySection(category) {
  if (!category?.slug) {
    return null;
  }

  const params = new URLSearchParams({
    page: '1',
    limit: String(HOME_CATEGORY_SECTION_LIMIT),
  });
  const path = categoryPathParam(category);

  if (path) {
    params.set('path', path);
  }

  const response = await fetchApi(`/api/v1/public/categories/${encodeURIComponent(category.slug)}/posts?${params.toString()}`, {
    cache: 'no-store',
  });

  return {
    key: normalizeCategoryName(category.title || category.name || category.slug),
    category,
    articles: response.data.posts.map(sectionArticleMapper(category)),
    meta: response.meta,
  };
}

async function getHomeCategorySections({ categories, posts }) {
  const postCategoryNames = new Set(
    posts
      .map((post) => normalizeCategoryName(post.primaryCategory?.name))
      .filter(Boolean),
  );
  const priorityCategoryNames = new Set(PRIORITY_HOME_CATEGORIES);
  const configuredHomeCategories = categories.filter((category) => category.showOnHome);
  const sourceCategories = configuredHomeCategories.length > 0 ? configuredHomeCategories : categories;
  const selected = sourceCategories
    .filter((category) => {
      const normalizedName = normalizeCategoryName(category.name || category.title || category.slug);

      return configuredHomeCategories.length > 0 ||
        postCategoryNames.has(normalizedName) ||
        priorityCategoryNames.has(normalizedName);
    })
    .slice(0, HOME_CATEGORY_PREFETCH_LIMIT);

  const sections = await Promise.all(
    selected.map(async (category) => {
      try {
        return await fetchHomeCategorySection(category);
      } catch {
        return null;
      }
    }),
  );

  return sections.filter((section) => section?.articles?.length > 0);
}

export async function getHomeFeed() {
  try {
    const [postsResponse, categoriesResponse, summaryResponse, opinionPostsResponse] = await Promise.all([
      fetchApi('/api/v1/public/posts?limit=50', { cache: 'no-store' }),
      fetchApi('/api/v1/public/categories', { cache: 'no-store' }),
      fetchApi('/api/v1/public/site-summary', { cache: 'no-store' }),
      fetchApi('/api/v1/public/categories/opinion/posts?limit=15', { cache: 'no-store' }).catch(() => null),
    ]);
    const categories = categoriesResponse.data.map(mapApiCategory);

    // Merge opinion articles to guarantee they are never crowded out of the feed by automated news
    const rawPosts = Array.isArray(postsResponse.data) ? [...postsResponse.data] : [];
    const seenPostKeys = new Set(rawPosts.map((p) => p.slug || p.id));
    if (Array.isArray(opinionPostsResponse?.data)) {
      for (const opPost of opinionPostsResponse.data) {
        const key = opPost.slug || opPost.id;
        if (!seenPostKeys.has(key)) {
          rawPosts.push(opPost);
          seenPostKeys.add(key);
        }
      }
    }

    const categorySections = await getHomeCategorySections({
      categories,
      posts: rawPosts,
    });

    return {
      source: 'api',
      articles: rawPosts.map(mapApiPostToArticle),
      categories,
      categorySections,
      summary: mapApiSummary(summaryResponse.data),
    };
  } catch (error) {
    if (!shouldUseApiFallback()) {
      throw error;
    }

    return {
      source: process.env.NODE_ENV === 'production' ? 'fallback' : 'mock',
      articles: process.env.NODE_ENV === 'production' ? [] : mockArticles,
      categories: [],
      categorySections: [],
      summary: null,
      error: error.message,
    };
  }
}

export async function getArticleBySlug(slug) {
  const response = await fetchApi(`/api/v1/public/posts/${encodeURIComponent(slug)}`, {
    cache: 'no-store',
  });

  return mapApiPostToArticle(response.data, 0, { includeContent: true });
}

export async function getArticleById(id) {
  const response = await fetchApi(`/api/v1/public/posts/id/${encodeURIComponent(id)}`, {
    cache: 'no-store',
  });

  return mapApiPostToArticle(response.data, 0, { includeContent: true });
}

export async function getPageBySlug(slug) {
  const response = await fetchApi(`/api/v1/public/pages/${encodeURIComponent(slug)}`, {
    next: { revalidate: 60 },
  });

  return response.data;
}

export async function getPageById(id) {
  const response = await fetchApi(`/api/v1/public/pages/id/${encodeURIComponent(id)}`, {
    next: { revalidate: 60 },
  });

  return response.data;
}

export async function getAuthorArchiveById(id, page = 1) {
  const response = await fetchApi(`/api/v1/public/authors/id/${encodeURIComponent(id)}?page=${page}&limit=12`, {
    next: { revalidate: 180 },
  });

  return {
    ...mapApiAuthorArchive(response.data),
    meta: response.meta,
  };
}

export async function getProductById(id) {
  const response = await fetchApi(`/api/v1/public/products/id/${encodeURIComponent(id)}`, {
    next: { revalidate: 300 },
  });

  return mapApiProduct(response.data);
}

export async function getWebStoryById(id) {
  const response = await fetchApi(`/api/v1/public/web-stories/id/${encodeURIComponent(id)}`, {
    next: { revalidate: 300 },
  });

  return mapApiWebStory(response.data);
}

export async function resolvePublicRoute(path) {
  const response = await fetchApi(`/api/v1/public/route?path=${encodeURIComponent(path)}`, {
    cache: 'no-store',
  });

  return response.data;
}

export async function getCategoryFeed(slug, page = 1, options = {}) {
  const params = new URLSearchParams({
    page: String(page),
    limit: '24',
  });

  if (options.path) {
    params.set('path', options.path);
  }

  const response = await fetchApi(`/api/v1/public/categories/${encodeURIComponent(slug)}/posts?${params.toString()}`, {
    next: { revalidate: 60 },
  });

  return {
    category: mapApiCategory(response.data.category),
    articles: response.data.posts.map(mapApiPostToArticle),
    meta: response.meta,
  };
}

export async function getCategoryFeedById(id, page = 1) {
  const response = await fetchApi(`/api/v1/public/categories/id/${encodeURIComponent(id)}/posts?page=${page}&limit=24`, {
    next: { revalidate: 60 },
  });

  return {
    category: mapApiCategory(response.data.category),
    articles: response.data.posts.map(mapApiPostToArticle),
    meta: response.meta,
  };
}

export async function getTagFeedById(id, page = 1) {
  const response = await fetchApi(`/api/v1/public/tags/id/${encodeURIComponent(id)}/posts?page=${page}&limit=24`, {
    next: { revalidate: 60 },
  });

  return {
    tag: mapApiTag(response.data.tag),
    articles: response.data.posts.map(mapApiPostToArticle),
    meta: response.meta,
  };
}

export async function getPublicCategories(options = {}) {
  const params = new URLSearchParams();

  if (options.menuOnly) params.set('menuOnly', 'true');

  const response = await fetchApi(`/api/v1/public/categories?${params.toString()}`, {
    next: { revalidate: 300 },
  });

  return response.data.map(mapApiCategory);
}

export async function searchPublicPosts(query, page = 1) {
  const params = new URLSearchParams();

  if (query) params.set('q', query);
  params.set('page', String(page));
  params.set('limit', '24');

  const response = await fetchApi(`/api/v1/public/posts?${params.toString()}`, {
    next: { revalidate: 60 },
  });

  return {
    articles: response.data.map(mapApiPostToArticle),
    meta: response.meta,
  };
}

export async function getCmsSummary(accessToken) {
  try {
    if (!accessToken) {
      throw new Error('Missing CMS access token');
    }

    const response = await fetchProtectedApi('/api/v1/cms/summary', accessToken);

    return mapApiSummary(response.data);
  } catch (error) {
    return {
      source: 'unavailable',
      counts: {},
      recentPosts: [],
      latestImportRun: null,
      error: error.message,
    };
  }
}

export async function getCmsPostRankings(accessToken, { period = 'week', limit = 10 } = {}) {
  try {
    if (!accessToken) {
      throw new Error('Missing CMS access token');
    }

    const response = await fetchProtectedApi(
      `/api/v1/cms/analytics/rankings?period=${encodeURIComponent(period)}&limit=${encodeURIComponent(limit)}`,
      accessToken
    );

    return response.data;
  } catch (error) {
    return {
      period,
      rankings: [],
      error: error.message,
    };
  }
}

export async function getCmsPosts(accessToken, filters = {}) {
  const params = new URLSearchParams();

  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.status) params.set('status', filters.status);
  if (filters.q) params.set('q', filters.q);

  try {
    const response = await fetchProtectedApi(`/api/v1/cms/posts?${params.toString()}`, accessToken);

    return {
      posts: response.data || [],
      meta: response.meta || {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
      },
    };
  } catch (error) {
    return {
      posts: [],
      meta: {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
      },
      error: error.message,
    };
  }
}

export async function getCmsPost(accessToken, id) {
  try {
    const response = await fetchProtectedApi(`/api/v1/cms/posts/${encodeURIComponent(id)}`, accessToken);

    return {
      post: response.data,
    };
  } catch (error) {
    return {
      post: null,
      error: error.message,
    };
  }
}

export async function getCmsPages(accessToken, filters = {}) {
  const params = new URLSearchParams();

  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.status) params.set('status', filters.status);
  if (filters.q) params.set('q', filters.q);

  try {
    const response = await fetchProtectedApi(`/api/v1/cms/pages?${params.toString()}`, accessToken);

    return {
      pages: response.data || [],
      meta: response.meta || {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
      },
    };
  } catch (error) {
    return {
      pages: [],
      meta: {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
      },
      error: error.message,
    };
  }
}

export async function getCmsPage(accessToken, id) {
  try {
    const response = await fetchProtectedApi(`/api/v1/cms/pages/${encodeURIComponent(id)}`, accessToken);

    return {
      page: response.data,
    };
  } catch (error) {
    return {
      page: null,
      error: error.message,
    };
  }
}

export async function getCmsAuditLogs(accessToken, filters = {}) {
  const params = new URLSearchParams();

  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.action) params.set('action', filters.action);
  if (filters.entityType) params.set('entityType', filters.entityType);

  try {
    const response = await fetchProtectedApi(`/api/v1/cms/audit-logs?${params.toString()}`, accessToken);

    return {
      logs: response.data || [],
      meta: response.meta || {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
      },
    };
  } catch (error) {
    return {
      logs: [],
      meta: {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
      },
      error: error.message,
    };
  }
}

export async function getCmsComments(accessToken, filters = {}) {
  const params = new URLSearchParams();

  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.status) params.set('status', filters.status);
  if (filters.q) params.set('q', filters.q);

  try {
    const response = await fetchProtectedApi(`/api/v1/cms/comments?${params.toString()}`, accessToken);

    return {
      comments: response.data || [],
      meta: response.meta || {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
      },
    };
  } catch (error) {
    return {
      comments: [],
      meta: {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 1,
      },
      error: error.message,
    };
  }
}

export async function getCmsMedia(accessToken, filters = {}) {
  const params = new URLSearchParams();

  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.type) params.set('type', filters.type);
  if (filters.q) params.set('q', filters.q);

  try {
    const response = await fetchProtectedApi(`/api/v1/cms/media?${params.toString()}`, accessToken);

    return {
      media: response.data || [],
      meta: response.meta || {
        page: 1,
        limit: 24,
        total: 0,
        totalPages: 1,
      },
    };
  } catch (error) {
    return {
      media: [],
      meta: {
        page: 1,
        limit: 24,
        total: 0,
        totalPages: 1,
      },
      error: error.message,
    };
  }
}

export async function getCmsMediaAsset(accessToken, id) {
  try {
    const response = await fetchProtectedApi(`/api/v1/cms/media/${encodeURIComponent(id)}`, accessToken);

    return {
      media: response.data,
    };
  } catch (error) {
    return {
      media: null,
      error: error.message,
    };
  }
}

export async function getCmsCategories(accessToken, filters = {}) {
  const params = new URLSearchParams();

  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.q) params.set('q', filters.q);

  try {
    const response = await fetchProtectedApi(`/api/v1/cms/categories?${params.toString()}`, accessToken);

    return {
      categories: response.data || [],
      meta: response.meta || {
        page: 1,
        limit: 50,
        total: 0,
        totalPages: 1,
      },
    };
  } catch (error) {
    return {
      categories: [],
      meta: {
        page: 1,
        limit: 50,
        total: 0,
        totalPages: 1,
      },
      error: error.message,
    };
  }
}

export async function getCmsTags(accessToken, filters = {}) {
  const params = new URLSearchParams();

  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.q) params.set('q', filters.q);

  try {
    const response = await fetchProtectedApi(`/api/v1/cms/tags?${params.toString()}`, accessToken);

    return {
      tags: response.data || [],
      meta: response.meta || {
        page: 1,
        limit: 50,
        total: 0,
        totalPages: 1,
      },
    };
  } catch (error) {
    return {
      tags: [],
      meta: {
        page: 1,
        limit: 50,
        total: 0,
        totalPages: 1,
      },
      error: error.message,
    };
  }
}

export async function getCmsRedirects(accessToken, filters = {}) {
  const params = new URLSearchParams();

  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.q) params.set('q', filters.q);
  if (typeof filters.isActive === 'boolean') params.set('isActive', String(filters.isActive));

  try {
    const response = await fetchProtectedApi(`/api/v1/cms/redirects?${params.toString()}`, accessToken);

    return {
      redirects: response.data || [],
      meta: response.meta || {
        page: 1,
        limit: 50,
        total: 0,
        totalPages: 1,
      },
    };
  } catch (error) {
    return {
      redirects: [],
      meta: {
        page: 1,
        limit: 50,
        total: 0,
        totalPages: 1,
      },
      error: error.message,
    };
  }
}

export async function getCmsAutoPostSettings(accessToken) {
  try {
    if (!accessToken) {
      throw new Error('Missing CMS access token');
    }

    const response = await fetchProtectedApi('/api/v1/cms/auto-post/settings', accessToken);

    return response.data?.settings || {
      sources: '',
      aiProvider: 'gemini',
      apiKeyConfigured: false,
      postStatus: 'DRAFT',
      categoryIds: [],
      processedCount: 0,
    };
  } catch (error) {
    return {
      sources: '',
      aiProvider: 'gemini',
      apiKeyConfigured: false,
      postStatus: 'DRAFT',
      categoryIds: [],
      processedCount: 0,
      error: error.message,
    };
  }
}

export async function getCmsForms(accessToken) {
  try {
    const response = await fetchProtectedApi('/api/v1/cms/forms', accessToken);
    return {
      forms: response.data || [],
    };
  } catch (error) {
    return {
      forms: [],
      error: error.message,
    };
  }
}

export async function getCmsFormDetail(accessToken, id) {
  try {
    const response = await fetchProtectedApi(`/api/v1/cms/forms/${encodeURIComponent(id)}`, accessToken);
    return {
      form: response.data || null,
    };
  } catch (error) {
    return {
      form: null,
      error: error.message,
    };
  }
}

export async function getSitemapRoutes() {
  const response = await fetchApi('/api/v1/public/sitemap-routes', { next: { revalidate: 300 } });

  return response.data;
}

export async function getPublicJobs(options = {}) {
  try {
    const params = new URLSearchParams();
    if (options.page) params.set('page', String(options.page));
    if (options.limit) params.set('limit', String(options.limit));
    if (options.q) params.set('q', options.q);
    if (options.location) params.set('location', options.location);
    if (options.workplaceType) params.set('workplaceType', options.workplaceType);
    if (options.employmentType) params.set('employmentType', options.employmentType);

    const queryStr = params.toString() ? `?${params.toString()}` : '';
    const response = await fetchApi(`/api/v1/public/jobs${queryStr}`, {
      next: { revalidate: 30 },
    });

    return {
      jobs: response?.data || [],
      total: response?.meta?.total || 0,
    };
  } catch (error) {
    return {
      jobs: [],
      total: 0,
      error: error.message,
    };
  }
}

export async function getJobBySlug(slug) {
  try {
    const response = await fetchApi(`/api/v1/public/jobs/${encodeURIComponent(slug)}`, {
      next: { revalidate: 30 },
    });

    return response?.data || null;
  } catch {
    return null;
  }
}

// ==================== CMS LIVE STREAM SETTINGS ====================
export async function getCmsLiveStreamSettings(accessToken) {
  try {
    const res = await fetchProtectedApi('/api/v1/cms/settings/live-stream', accessToken);
    return res?.data || null;
  } catch (error) {
    return { error: error.message };
  }
}

export async function updateCmsLiveStreamSettings(accessToken, payload) {
  return fetchProtectedApi('/api/v1/cms/settings/live-stream', accessToken, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

// ==================== CMS SPONSORED POSTS / PUBLICIDAD ====================
export async function getCmsSponsoredPosts(accessToken) {
  try {
    const res = await fetchProtectedApi('/api/v1/cms/sponsored-posts', accessToken);
    return res?.data?.ads || [];
  } catch {
    return [];
  }
}

export async function createCmsSponsoredPost(accessToken, payload) {
  return fetchProtectedApi('/api/v1/cms/sponsored-posts', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function updateCmsSponsoredPost(accessToken, id, payload) {
  return fetchProtectedApi(`/api/v1/cms/sponsored-posts/${encodeURIComponent(id)}`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function toggleCmsSponsoredPost(accessToken, id) {
  return fetchProtectedApi(`/api/v1/cms/sponsored-posts/${encodeURIComponent(id)}/toggle`, accessToken, {
    method: 'PATCH',
  });
}

export async function deleteCmsSponsoredPost(accessToken, id) {
  return fetchProtectedApi(`/api/v1/cms/sponsored-posts/${encodeURIComponent(id)}`, accessToken, {
    method: 'DELETE',
  });
}

// ==================== CMS JOBS / VACANTES ====================
export async function getCmsJobs(accessToken, { status, q, page = 1, limit = 30 } = {}) {
  try {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (q) params.set('q', q);
    if (page) params.set('page', String(page));
    if (limit) params.set('limit', String(limit));

    const res = await fetchProtectedApi(`/api/v1/cms/jobs?${params.toString()}`, accessToken);
    return {
      jobs: res?.data?.jobs || [],
      meta: res?.data?.meta || { total: 0, page: 1, limit: 30, totalPages: 1 },
    };
  } catch (error) {
    return { jobs: [], meta: { total: 0, page: 1, limit: 30, totalPages: 1 }, error: error.message };
  }
}

export async function updateCmsJobStatus(accessToken, id, status) {
  return fetchProtectedApi(`/api/v1/cms/jobs/${encodeURIComponent(id)}/status`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

export async function updateCmsJob(accessToken, id, payload) {
  return fetchProtectedApi(`/api/v1/cms/jobs/${encodeURIComponent(id)}`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function deleteCmsJob(accessToken, id) {
  return fetchProtectedApi(`/api/v1/cms/jobs/${encodeURIComponent(id)}`, accessToken, {
    method: 'DELETE',
  });
}

export async function getCmsJobApplications(accessToken, id) {
  try {
    const res = await fetchProtectedApi(`/api/v1/cms/jobs/${encodeURIComponent(id)}/applications`, accessToken);
    return res?.data?.applications || [];
  } catch {
    return [];
  }
}

// ==================== CMS COMMUNITY MODERATION ====================
export async function getCmsCommunityPosts(accessToken, { q, page = 1, limit = 30 } = {}) {
  try {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (page) params.set('page', String(page));
    if (limit) params.set('limit', String(limit));

    const res = await fetchProtectedApi(`/api/v1/cms/community-posts?${params.toString()}`, accessToken);
    return {
      posts: res?.data?.posts || [],
      meta: res?.data?.meta || { total: 0, page: 1, limit: 30, totalPages: 1 },
    };
  } catch (error) {
    return { posts: [], meta: { total: 0, page: 1, limit: 30, totalPages: 1 }, error: error.message };
  }
}

export async function deleteCmsCommunityPost(accessToken, id) {
  return fetchProtectedApi(`/api/v1/cms/community-posts/${encodeURIComponent(id)}`, accessToken, {
    method: 'DELETE',
  });
}

export async function getCmsCommunityComments(accessToken, id) {
  try {
    const res = await fetchProtectedApi(`/api/v1/cms/community-posts/${encodeURIComponent(id)}/comments`, accessToken);
    return res?.data?.comments || [];
  } catch {
    return [];
  }
}

export async function deleteCmsCommunityComment(accessToken, id) {
  return fetchProtectedApi(`/api/v1/cms/community-comments/${encodeURIComponent(id)}`, accessToken, {
    method: 'DELETE',
  });
}

// ==================== CMS USER MANAGEMENT ====================
export async function getCmsUsers(accessToken, { q, status = 'ALL', role = 'ALL', page = 1, limit = 30 } = {}) {
  try {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (status && status !== 'ALL') params.set('status', status);
    if (role && role !== 'ALL') params.set('role', role);
    if (page) params.set('page', String(page));
    if (limit) params.set('limit', String(limit));

    const res = await fetchProtectedApi(`/api/v1/cms/users?${params.toString()}`, accessToken);
    return {
      users: res?.data?.users || [],
      meta: res?.data?.meta || { total: 0, page: 1, limit: 30, totalPages: 1 },
      stats: res?.data?.stats || { total: 0, active: 0, suspended: 0, locked: 0 },
    };
  } catch (error) {
    console.error('Error in getCmsUsers:', error);
    return {
      users: [],
      meta: { total: 0, page: 1, limit: 30, totalPages: 1 },
      stats: { total: 0, active: 0, suspended: 0, locked: 0 },
      error: error.message,
    };
  }
}

export async function unlockCmsUser(accessToken, id) {
  return fetchProtectedApi(`/api/v1/cms/users/${encodeURIComponent(id)}/unlock`, accessToken, {
    method: 'POST',
  });
}

export async function updateCmsUserStatus(accessToken, id, status) {
  return fetchProtectedApi(`/api/v1/cms/users/${encodeURIComponent(id)}/status`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

export async function resetCmsUserPassword(accessToken, id, customPassword = null) {
  return fetchProtectedApi(`/api/v1/cms/users/${encodeURIComponent(id)}/reset-password`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(customPassword ? { password: customPassword } : {}),
  });
}

export async function updateCmsUserRole(accessToken, id, role) {
  return fetchProtectedApi(`/api/v1/cms/users/${encodeURIComponent(id)}/role`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
}

