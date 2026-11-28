import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, Image, TouchableOpacity, ActivityIndicator, Share, Platform, KeyboardAvoidingView, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { useNotification } from '@/context/NotificationContext';
import { fetchPostBySlug, Post, registerPostShare } from '@/services/api';
import {
  isArticleSavedOffline,
  saveArticleOffline,
  removeOfflineArticle,
  getOfflineArticle,
} from '@/services/offlineStorage';
import { GutenbergRenderer } from '@/components/GutenbergRenderer';
import { EngagementBar } from '@/components/EngagementBar';
import { CommentSection } from '@/components/CommentSection';
import { ArrowLeft, Share2, Clock, User, Quote, ShieldCheck, Mail, ExternalLink, Download, Check, WifiOff } from 'lucide-react-native';

export default function ArticleDetailScreen() {
  const { slug, id } = useLocalSearchParams<{ slug: string; id?: string }>();
  const { colors } = useTheme();
  const { toast } = useNotification();
  const router = useRouter();
  const [post, setPost] = useState<Post | null>(null);
  const [loading, setLoading] = useState(true);
  const [isOfflineSaved, setIsOfflineSaved] = useState(false);
  const [offlineSaving, setOfflineSaving] = useState(false);
  const [isLoadedOffline, setIsLoadedOffline] = useState(false);
  const scrollViewRef = useRef<ScrollView>(null);
  const commentsLayoutY = useRef(0);

  useEffect(() => {
    if (slug || id) {
      setLoading(true);
      setPost(null);
      setIsLoadedOffline(false);
      scrollViewRef.current?.scrollTo({ y: 0, animated: false });

      const targetKey = (slug || id) as string;
      isArticleSavedOffline(targetKey).then(setIsOfflineSaved);

      fetchPostBySlug(slug, id)
        .then((data) => {
          if (data) {
            setPost(data);
            isArticleSavedOffline(data.slug || data.id).then(setIsOfflineSaved);
          } else {
            // If API returned null, fallback to offline storage
            getOfflineArticle(targetKey).then((offlinePost) => {
              if (offlinePost) {
                setPost(offlinePost as any);
                setIsOfflineSaved(true);
                setIsLoadedOffline(true);
              }
            });
          }
          setLoading(false);
        })
        .catch(async (err) => {
          console.warn('[Article] Error loading article from network, checking offline storage:', slug, id, err);
          const offlinePost = await getOfflineArticle(targetKey);
          if (offlinePost) {
            setPost(offlinePost as any);
            setIsOfflineSaved(true);
            setIsLoadedOffline(true);
          }
          setLoading(false);
        });
    }
  }, [slug, id]);

  const handleToggleOffline = async () => {
    if (!post || offlineSaving) return;
    setOfflineSaving(true);
    try {
      if (isOfflineSaved) {
        await removeOfflineArticle(post.slug || post.id);
        setIsOfflineSaved(false);
        toast.info('Artículo eliminado', 'Se quitó de las descargas para lectura offline');
      } else {
        await saveArticleOffline(post);
        setIsOfflineSaved(true);
        toast.success('Descargado offline', 'Ahora puedes leer este artículo sin conexión a internet');
      }
    } catch (err) {
      console.warn('[Offline] Error toggling offline save:', err);
      toast.error('Error', 'No se pudo guardar el artículo offline');
    } finally {
      setOfflineSaving(false);
    }
  };

  const handleShare = async () => {
    if (post) {
      try {
        const shareUrl = `https://hackeandoelsistema.net/${post.slug}/`;
        const result = await Share.share({
          title: post.title,
          message: Platform.OS === 'android' ? `${post.title}\n\n${shareUrl}` : post.title,
          url: shareUrl,
        });

        if (result.action === Share.sharedAction) {
          registerPostShare(post.id, 'native');
        }
      } catch (err) {
        console.warn('[Share] Error sharing post:', err);
      }
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Detail Header Bar */}
      <View style={[styles.header, { backgroundColor: colors.headerBackground, borderBottomColor: colors.border }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <ArrowLeft size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
          {post?.title || 'Noticia'}
        </Text>
        <View style={styles.headerRightActions}>
          <TouchableOpacity
            style={[
              styles.headerActionBtn,
              isOfflineSaved && { backgroundColor: 'rgba(22, 163, 74, 0.15)', borderColor: '#16A34A' },
            ]}
            onPress={handleToggleOffline}
            activeOpacity={0.7}
            disabled={offlineSaving}
          >
            {offlineSaving ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : isOfflineSaved ? (
              <Check size={18} color="#16A34A" />
            ) : (
              <Download size={18} color={colors.text} />
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerActionBtn} onPress={handleShare} activeOpacity={0.7}>
            <Share2 size={18} color={colors.text} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Banner if loaded in offline mode */}
      {isLoadedOffline ? (
        <View style={[styles.offlineBanner, { backgroundColor: '#1E293B', borderBottomColor: '#334155' }]}>
          <WifiOff size={14} color="#38BDF8" style={{ marginRight: 6 }} />
          <Text style={styles.offlineBannerText}>
            Modo sin conexión • Mostrando versión guardada en el dispositivo
          </Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textMuted }]}>Cargando artículo...</Text>
        </View>
      ) : post ? (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
        >
          <ScrollView ref={scrollViewRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {/* Category Badge & Offline status */}
          <View style={styles.badgeRow}>
            <View style={[styles.categoryBadge, { backgroundColor: post.isOpinion ? colors.badgeOpinionBg : colors.inputBackground }]}>
              {post.isOpinion ? <Quote size={12} color={colors.primary} style={{ marginRight: 4 }} /> : null}
              <Text style={[styles.categoryText, { color: post.isOpinion ? colors.badgeOpinionText : colors.primary }]}>
                {post.category?.toUpperCase() || 'NOTICIAS'}
              </Text>
            </View>

            {isOfflineSaved ? (
              <View style={[styles.savedOfflineBadge, { backgroundColor: 'rgba(22, 163, 74, 0.12)' }]}>
                <Check size={11} color="#16A34A" style={{ marginRight: 4 }} />
                <Text style={styles.savedOfflineText}>Guardado Offline</Text>
              </View>
            ) : null}
          </View>

          {/* Title */}
          <Text style={[styles.title, { color: colors.text }]}>{post.title}</Text>

          {/* Meta Information Row */}
          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <User size={13} color={colors.textMuted} style={{ marginRight: 4 }} />
              <Text style={[styles.metaText, { color: colors.textMuted }]}>{post.author?.name || 'Redacción HES'}</Text>
            </View>
            {post.publishedAt ? (
              <View style={styles.metaItem}>
                <Clock size={13} color={colors.textMuted} style={{ marginRight: 4 }} />
                <Text style={[styles.metaText, { color: colors.textMuted }]}>
                  {new Date(post.publishedAt).toLocaleDateString('es-DO', { year: 'numeric', month: 'short', day: 'numeric' })}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Featured Image */}
          {post.featuredImage ? (
            <Image source={{ uri: post.featuredImage, cache: 'force-cache' }} style={styles.featuredImage} resizeMode="cover" fadeDuration={0} />
          ) : null}

          {/* Excerpt Lead (only when distinct from full body) */}
          {post.excerpt && post.content && post.excerpt.trim() !== post.content.replace(/<[^>]+>/g, '').trim() ? (
            <Text style={[styles.excerptLead, { color: colors.textMuted, borderLeftColor: colors.primary }]}>
              {post.excerpt}
            </Text>
          ) : null}

          {/* Article Body Content */}
          <GutenbergRenderer content={post.content || post.excerpt || ''} postId={post.id} />

          {/* Transparencia Editorial y Fuente Original (Google Play News Compliance) */}
          <View style={[styles.editorialCard, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
            <View style={styles.editorialBadgeRow}>
              <ShieldCheck size={14} color={colors.primary} style={{ marginRight: 6 }} />
              <Text style={[styles.editorialBadgeText, { color: colors.primary }]}>
                INFORMACIÓN EDITORIAL & FUENTE ORIGINAL
              </Text>
            </View>
            <Text style={[styles.editorialAttribution, { color: colors.text }]}>
              Publicado por <Text style={{ fontWeight: '800' }}>Hackeando El Sistema</Text>
            </Text>
            <Text style={[styles.editorialDetails, { color: colors.textMuted }]}>
              Redacción / Autoría: <Text style={{ color: colors.text, fontWeight: '600' }}>{post.author?.name || 'Redacción HES'}</Text>
              {post.publishedAt ? ` • ${new Date(post.publishedAt).toLocaleDateString('es-DO', { year: 'numeric', month: 'long', day: 'numeric' })}` : ''}
            </Text>
            <View style={styles.editorialButtonsRow}>
              <TouchableOpacity
                style={[styles.editorialBtn, { backgroundColor: colors.cardBackground, borderColor: colors.border }]}
                onPress={() => router.push('/contact' as any)}
                activeOpacity={0.7}
              >
                <Mail size={13} color={colors.primary} style={{ marginRight: 6 }} />
                <Text style={[styles.editorialBtnText, { color: colors.text }]}>Contacto Editorial</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editorialBtn, { backgroundColor: colors.cardBackground, borderColor: colors.border }]}
                onPress={() => Linking.openURL(`https://hackeandoelsistema.net/${post.slug}/`)}
                activeOpacity={0.7}
              >
                <ExternalLink size={13} color={colors.textMuted} style={{ marginRight: 6 }} />
                <Text style={[styles.editorialBtnText, { color: colors.text }]}>Fuente Web</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Barra de interacción social: Likes, Comentarios, Compartir */}
          <EngagementBar
            postId={post.id}
            postTitle={post.title}
            postSlug={post.slug}
            initialLikeCount={post.likeCount || 0}
            initialCommentCount={post.commentCount || (post.comments?.length ?? 0)}
            initialShareCount={post.shareCount || 0}
            onCommentsPress={() => {
              if (commentsLayoutY.current > 0) {
                scrollViewRef.current?.scrollTo({ y: commentsLayoutY.current, animated: true });
              }
            }}
          />

          {/* Sección de comentarios bidireccionales con la web */}
          <View onLayout={(e) => { commentsLayoutY.current = e.nativeEvent.layout.y; }}>
            <CommentSection
              postId={post.id}
              initialComments={post.comments || []}
            />
          </View>

          {/* Artículos Relacionados */}
          {post.relatedPosts && post.relatedPosts.length > 0 ? (
            <View style={styles.relatedSection}>
              <View style={styles.relatedHeaderRow}>
                <View style={[styles.relatedAccent, { backgroundColor: colors.primary }]} />
                <Text style={[styles.relatedSectionTitle, { color: colors.text }]}>
                  ARTÍCULOS RELACIONADOS
                </Text>
              </View>
              <View style={styles.relatedList}>
                {post.relatedPosts.map((related) => (
                  <TouchableOpacity
                    key={related.id || related.slug}
                    style={[styles.relatedCard, { backgroundColor: colors.cardBackground, borderColor: colors.border }]}
                    onPress={() => router.push(`/article/${related.slug}` as any)}
                    activeOpacity={0.7}
                  >
                    {related.featuredImage ? (
                      <Image source={{ uri: related.featuredImage, cache: 'force-cache' }} style={styles.relatedThumbnail} resizeMode="cover" fadeDuration={0} />
                    ) : null}
                    <View style={styles.relatedContent}>
                      {related.category ? (
                        <Text style={[styles.relatedCategory, { color: colors.primary }]}>
                          {related.category.toUpperCase()}
                        </Text>
                      ) : null}
                      <Text style={[styles.relatedTitle, { color: colors.text }]} numberOfLines={2}>
                        {related.title}
                      </Text>
                      {related.publishedAt ? (
                        <Text style={[styles.relatedDate, { color: colors.textMuted }]}>
                          {new Date(related.publishedAt).toLocaleDateString('es-DO', { month: 'short', day: 'numeric', year: 'numeric' })}
                        </Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      ) : (
        <View style={styles.loadingBox}>
          <Text style={{ color: colors.text }}>No se pudo cargar el artículo.</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    borderBottomWidth: 1,
  },
  backBtn: {
    padding: 8,
  },
  headerTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    marginHorizontal: 10,
    textAlign: 'center',
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  headerActionBtn: {
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
  },
  offlineBannerText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#38BDF8',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  savedOfflineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(22, 163, 74, 0.3)',
  },
  savedOfflineText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#16A34A',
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
  content: {
    padding: 16,
  },
  categoryBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    marginBottom: 10,
  },
  categoryText: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  title: {
    fontSize: 22,
    fontWeight: '900',
    lineHeight: 28,
    marginBottom: 12,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 16,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaText: {
    fontSize: 12,
  },
  featuredImage: {
    width: '100%',
    height: 220,
    borderRadius: 12,
    marginBottom: 16,
  },
  excerptLead: {
    fontSize: 16,
    fontStyle: 'italic',
    lineHeight: 24,
    paddingLeft: 12,
    borderLeftWidth: 3,
    marginBottom: 16,
  },
  relatedSection: {
    marginTop: 24,
    marginBottom: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
  },
  relatedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    gap: 8,
  },
  relatedAccent: {
    width: 4,
    height: 16,
    borderRadius: 2,
  },
  relatedSectionTitle: {
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  relatedList: {
    gap: 12,
  },
  relatedCard: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    padding: 10,
    gap: 12,
    alignItems: 'center',
  },
  relatedThumbnail: {
    width: 80,
    height: 60,
    borderRadius: 8,
  },
  relatedContent: {
    flex: 1,
  },
  relatedCategory: {
    fontSize: 10,
    fontWeight: '800',
    marginBottom: 2,
  },
  relatedTitle: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
    marginBottom: 4,
  },
  relatedDate: {
    fontSize: 11,
  },
  editorialCard: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginVertical: 16,
  },
  editorialBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  editorialBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  editorialAttribution: {
    fontSize: 13,
    marginBottom: 3,
  },
  editorialDetails: {
    fontSize: 12,
    marginBottom: 10,
  },
  editorialButtonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  editorialBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  editorialBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
});
