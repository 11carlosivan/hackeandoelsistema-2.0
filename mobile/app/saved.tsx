import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { HeaderBar } from '@/components/HeaderBar';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { fetchSavedPosts, togglePostSave } from '@/services/api';
import {
  getOfflineArticles,
  removeOfflineArticle,
  clearOfflineArticles,
  getOfflineStorageEstimate,
  subscribeToOfflineChanges,
  OfflineArticle,
} from '@/services/offlineStorage';
import {
  Bookmark,
  ChevronRight,
  Trash2,
  Share2,
  Newspaper,
  MessageSquare,
  Video,
  BarChart2,
  Clock,
  Download,
  WifiOff,
  HardDrive,
} from 'lucide-react-native';

export default function SavedScreen() {
  const { colors } = useTheme();
  const { token } = useAuth();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<'offline' | 'news' | 'posts' | 'videos' | 'polls'>('offline');
  const [savedItems, setSavedItems] = useState<any[]>([]);
  const [offlineArticles, setOfflineArticles] = useState<OfflineArticle[]>([]);
  const [storageEstimate, setStorageEstimate] = useState<string>('0 KB');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadOffline = useCallback(async () => {
    const [articles, estimate] = await Promise.all([
      getOfflineArticles(),
      getOfflineStorageEstimate(),
    ]);
    setOfflineArticles(articles);
    setStorageEstimate(estimate);
  }, []);

  const loadSaved = useCallback(async () => {
    if (activeTab === 'offline') {
      await loadOffline();
      setLoading(false);
      setRefreshing(false);
      return;
    }

    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      const items = await fetchSavedPosts(token);
      setSavedItems(items);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeTab, token, loadOffline]);

  useEffect(() => {
    setLoading(true);
    loadSaved();
  }, [loadSaved]);

  useEffect(() => {
    loadOffline();
    const unsubscribe = subscribeToOfflineChanges((articles) => {
      setOfflineArticles(articles);
      getOfflineStorageEstimate().then(setStorageEstimate);
    });
    return unsubscribe;
  }, [loadOffline]);

  const handleRemoveSaved = async (postId: string) => {
    if (!token) return;
    setSavedItems((prev) => prev.filter((p) => p.id !== postId));
    await togglePostSave(postId, false, token);
  };

  const handleRemoveOffline = (item: OfflineArticle) => {
    Alert.alert(
      'Eliminar descarga',
      `¿Deseas quitar "${item.title}" del almacenamiento offline?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            await removeOfflineArticle(item.slug || item.id);
            await loadOffline();
          },
        },
      ]
    );
  };

  const handleClearAllOffline = () => {
    if (offlineArticles.length === 0) return;
    Alert.alert(
      'Limpiar descargas offline',
      '¿Deseas eliminar todos los artículos guardados para leer sin conexión?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Limpiar Todo',
          style: 'destructive',
          onPress: async () => {
            await clearOfflineArticles();
            await loadOffline();
          },
        },
      ]
    );
  };

  const handleOpenItem = (slugOrId?: string) => {
    if (slugOrId) {
      router.push(`/article/${slugOrId}` as any);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <HeaderBar />

      <View style={styles.headerArea}>
        <View style={styles.titleRow}>
          <Bookmark size={22} color="#DC2626" style={{ marginRight: 8 }} />
          <Text style={[styles.heading, { color: colors.text }]}>Guardados</Text>
        </View>
        <Text style={[styles.subheading, { color: colors.textMuted }]}>
          Tus noticias descargadas para leer offline y publicaciones archivadas
        </Text>
      </View>

      {/* Tabs */}
      <View style={[styles.tabsRow, { borderBottomColor: colors.border }]}>
        {[
          { key: 'offline', label: 'Offline', icon: Download },
          { key: 'news', label: 'Noticias', icon: Newspaper },
          { key: 'posts', label: 'Comunidad', icon: MessageSquare },
          { key: 'videos', label: 'Videos', icon: Video },
          { key: 'polls', label: 'Encuestas', icon: BarChart2 },
        ].map((tab) => {
          const isSelected = activeTab === tab.key;
          const Icon = tab.icon;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[styles.tabBtn, isSelected && styles.activeTabBtn]}
              onPress={() => setActiveTab(tab.key as any)}
            >
              <Text
                style={[
                  styles.tabLabel,
                  { color: isSelected ? '#DC2626' : colors.textMuted },
                  isSelected && styles.activeTabLabel,
                ]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {loading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textMuted }]}>Cargando guardados...</Text>
        </View>
      ) : activeTab === 'offline' ? (
        // ==================== OFFLINE TAB ====================
        <View style={{ flex: 1 }}>
          {/* Offline Storage Status Bar */}
          <View style={[styles.storageBar, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
            <View style={styles.storageLeft}>
              <HardDrive size={15} color={colors.primary} style={{ marginRight: 6 }} />
              <Text style={[styles.storageText, { color: colors.text }]}>
                {offlineArticles.length} {offlineArticles.length === 1 ? 'artículo' : 'artículos'} • {storageEstimate} usados
              </Text>
            </View>
            {offlineArticles.length > 0 && (
              <TouchableOpacity onPress={handleClearAllOffline} hitSlop={8}>
                <Text style={[styles.clearBtnText, { color: colors.primary }]}>Limpiar todo</Text>
              </TouchableOpacity>
            )}
          </View>

          <FlatList
            data={offlineArticles}
            keyExtractor={(item) => String(item.id || item.slug)}
            contentContainerStyle={styles.listPadding}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  loadOffline().finally(() => setRefreshing(false));
                }}
                tintColor={colors.primary}
                colors={[colors.primary]}
              />
            }
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Download size={42} color={colors.textMuted} />
                <Text style={[styles.emptyTitle, { color: colors.text }]}>No hay artículos descargados</Text>
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                  Pulsa el botón de descarga en la parte superior de cualquier artículo para leerlo sin conexión cuando no tengas internet.
                </Text>
              </View>
            }
            renderItem={({ item }) => (
              <TouchableOpacity
                style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.border }]}
                onPress={() => handleOpenItem(item.slug || item.id)}
                activeOpacity={0.8}
              >
                <Image
                  source={{
                    uri: item.featuredImage || item.image || 'https://images.unsplash.com/photo-1585829365295-ab7cd400c167?w=300&auto=format&fit=crop&q=80',
                  }}
                  style={styles.cardImage}
                />
                <View style={styles.cardContent}>
                  <View style={styles.catRow}>
                    <View style={styles.offlineBadgeRow}>
                      <Text style={[styles.categoryBadge, { color: colors.primary }]}>
                        {item.category?.toUpperCase() || 'EDITORIAL'}
                      </Text>
                      <View style={styles.localDot} />
                      <Text style={[styles.localTag, { color: '#16A34A' }]}>En dispositivo</Text>
                    </View>
                    <TouchableOpacity onPress={() => handleRemoveOffline(item)} hitSlop={10}>
                      <Trash2 size={16} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>

                  <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={2}>
                    {item.title}
                  </Text>

                  {item.excerpt ? (
                    <Text style={[styles.cardExcerpt, { color: colors.textMuted }]} numberOfLines={1}>
                      {item.excerpt}
                    </Text>
                  ) : null}

                  <View style={styles.cardFooter}>
                    <Clock size={12} color={colors.textMuted} style={{ marginRight: 4 }} />
                    <Text style={[styles.cardDate, { color: colors.textMuted }]}>
                      {item.savedAt ? `Guardado ${new Date(item.savedAt).toLocaleDateString('es-DO', { month: 'short', day: 'numeric' })}` : 'Disponible offline'}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            )}
          />
        </View>
      ) : !token ? (
        // ==================== NOT LOGGED IN FOR SERVER TABS ====================
        <View style={styles.emptyBox}>
          <Bookmark size={48} color={colors.textMuted} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Inicia Sesión</Text>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            Regístrate o inicia sesión para sincronizar tus artículos guardados en la nube entre todos tus dispositivos.
          </Text>
          <TouchableOpacity
            style={[styles.loginBtn, { backgroundColor: colors.primary }]}
            onPress={() => router.push('/login' as any)}
          >
            <Text style={styles.loginBtnText}>Iniciar Sesión</Text>
          </TouchableOpacity>
        </View>
      ) : (
        // ==================== SERVER SAVED TABS ====================
        <FlatList
          data={savedItems}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listPadding}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadSaved();
              }}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Bookmark size={40} color={colors.textMuted} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>No tienes elementos guardados</Text>
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                Pulsa el icono de marcador en cualquier noticia o publicación comunitaria para guardarla aquí.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.card, { backgroundColor: colors.cardBackground, borderColor: colors.border }]}
              onPress={() => handleOpenItem(item.slug || item.id)}
              activeOpacity={0.8}
            >
              <Image
                source={{
                  uri: item.coverImage || item.featuredImage || 'https://images.unsplash.com/photo-1585829365295-ab7cd400c167?w=300&auto=format&fit=crop&q=80',
                }}
                style={styles.cardImage}
              />
              <View style={styles.cardContent}>
                <View style={styles.catRow}>
                  <Text style={[styles.categoryBadge, { color: colors.primary }]}>
                    {item.category?.name || item.category || 'EDITORIAL'}
                  </Text>
                  <TouchableOpacity onPress={() => handleRemoveSaved(item.id)} hitSlop={10}>
                    <Trash2 size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>

                <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={2}>
                  {item.title}
                </Text>

                <View style={styles.cardFooter}>
                  <Clock size={12} color={colors.textMuted} style={{ marginRight: 4 }} />
                  <Text style={[styles.cardDate, { color: colors.textMuted }]}>Guardado recientemente</Text>
                </View>
              </View>
            </TouchableOpacity>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerArea: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  heading: {
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  subheading: {
    fontSize: 13,
    lineHeight: 18,
  },
  tabsRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    paddingHorizontal: 16,
  },
  tabBtn: {
    paddingVertical: 10,
    marginRight: 20,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  activeTabBtn: {
    borderBottomColor: '#DC2626',
  },
  tabLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  activeTabLabel: {
    fontWeight: '900',
  },
  storageBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  storageLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  storageText: {
    fontSize: 12,
    fontWeight: '600',
  },
  clearBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  offlineBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  localDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#16A34A',
    marginHorizontal: 5,
  },
  localTag: {
    fontSize: 10,
    fontWeight: '700',
  },
  cardExcerpt: {
    fontSize: 12,
    marginTop: 2,
    marginBottom: 4,
  },
  listPadding: {
    padding: 16,
    gap: 12,
  },
  card: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    height: 104,
  },
  cardImage: {
    width: 100,
    height: '100%',
  },
  cardContent: {
    flex: 1,
    padding: 10,
    justifyContent: 'space-between',
  },
  catRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  categoryBadge: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 17,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardDate: {
    fontSize: 11,
  },
  loadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 13,
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginTop: 12,
    marginBottom: 6,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    marginBottom: 20,
  },
  loginBtn: {
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 20,
  },
  loginBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13,
  },
});
