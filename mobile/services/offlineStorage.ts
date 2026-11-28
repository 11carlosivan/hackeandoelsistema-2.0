import AsyncStorage from '@react-native-async-storage/async-storage';

export const OFFLINE_ARTICLES_STORAGE_KEY = 'hes_offline_articles';

export interface OfflineArticle {
  id: string;
  slug: string;
  title: string;
  excerpt?: string;
  content?: string;
  contentHtml?: string;
  featuredImage?: string | null;
  image?: string | null;
  category?: string;
  authorName?: string;
  author?: {
    id?: string;
    name: string;
    avatar?: string | null;
  };
  publishedAt?: string;
  readTime?: string;
  savedAt: string;
}

type OfflineChangeListener = (articles: OfflineArticle[]) => void;
const listeners = new Set<OfflineChangeListener>();

function notifyListeners(articles: OfflineArticle[]) {
  listeners.forEach((listener) => {
    try {
      listener(articles);
    } catch (e) {
      console.warn('[OfflineStorage] Error in listener:', e);
    }
  });
}

export function subscribeToOfflineChanges(listener: OfflineChangeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function getOfflineArticles(): Promise<OfflineArticle[]> {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_ARTICLES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('[OfflineStorage] Error reading offline articles:', err);
    return [];
  }
}

export async function getOfflineArticle(idOrSlug: string): Promise<OfflineArticle | null> {
  if (!idOrSlug) return null;
  const articles = await getOfflineArticles();
  const search = String(idOrSlug).toLowerCase().trim();
  return (
    articles.find(
      (item) =>
        String(item.id || '').toLowerCase() === search ||
        String(item.slug || '').toLowerCase() === search
    ) || null
  );
}

export async function isArticleSavedOffline(idOrSlug: string): Promise<boolean> {
  if (!idOrSlug) return false;
  const article = await getOfflineArticle(idOrSlug);
  return !!article;
}

export async function saveArticleOffline(article: any): Promise<boolean> {
  if (!article) return false;
  try {
    const articles = await getOfflineArticles();
    const id = String(article.id || article.postId || article.slug || '');
    const slug = String(article.slug || id);

    // Filter out existing copy
    const filtered = articles.filter(
      (item) =>
        String(item.id || '').toLowerCase() !== id.toLowerCase() &&
        String(item.slug || '').toLowerCase() !== slug.toLowerCase()
    );

    const offlineItem: OfflineArticle = {
      id,
      slug,
      title: article.title || 'Sin título',
      excerpt: article.excerpt || article.subtitle || '',
      content: article.content || article.contentHtml || '',
      contentHtml: article.contentHtml || article.content || '',
      featuredImage: article.featuredImage || article.image || null,
      image: article.featuredImage || article.image || null,
      category: article.category || (typeof article.categories?.[0] === 'string' ? article.categories[0] : 'Noticias'),
      authorName: article.author?.name || article.authorName || 'Redacción HES',
      author: article.author || { name: article.authorName || 'Redacción HES' },
      publishedAt: article.publishedAt || article.date || new Date().toISOString(),
      readTime: article.readTime || '3 MIN',
      savedAt: new Date().toISOString(),
    };

    const updated = [offlineItem, ...filtered].slice(0, 100);
    await AsyncStorage.setItem(OFFLINE_ARTICLES_STORAGE_KEY, JSON.stringify(updated));
    notifyListeners(updated);
    return true;
  } catch (err) {
    console.warn('[OfflineStorage] Error saving article offline:', err);
    return false;
  }
}

export async function removeOfflineArticle(idOrSlug: string): Promise<boolean> {
  if (!idOrSlug) return false;
  try {
    const articles = await getOfflineArticles();
    const search = String(idOrSlug).toLowerCase().trim();
    const filtered = articles.filter(
      (item) =>
        String(item.id || '').toLowerCase() !== search &&
        String(item.slug || '').toLowerCase() !== search
    );

    await AsyncStorage.setItem(OFFLINE_ARTICLES_STORAGE_KEY, JSON.stringify(filtered));
    notifyListeners(filtered);
    return true;
  } catch (err) {
    console.warn('[OfflineStorage] Error removing offline article:', err);
    return false;
  }
}

export async function clearOfflineArticles(): Promise<boolean> {
  try {
    await AsyncStorage.removeItem(OFFLINE_ARTICLES_STORAGE_KEY);
    notifyListeners([]);
    return true;
  } catch (err) {
    console.warn('[OfflineStorage] Error clearing offline articles:', err);
    return false;
  }
}

export async function getOfflineStorageEstimate(): Promise<string> {
  try {
    const raw = await AsyncStorage.getItem(OFFLINE_ARTICLES_STORAGE_KEY);
    if (!raw) return '0 KB';
    const bytes = typeof Blob !== 'undefined' ? new Blob([raw]).size : raw.length;
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  } catch {
    return '0 KB';
  }
}
