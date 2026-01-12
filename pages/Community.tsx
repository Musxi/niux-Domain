import React, { useEffect, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import { useUI } from '../contexts/UIContext';
import { useConfig } from '../contexts/ConfigContext';
import { CommunityService } from '../services/communityService';
import { CommunityPost, PostCategory } from '../types';
import { Button } from '../components/UI/Button';
import { Card } from '../components/UI/Card';
import { Modal } from '../components/UI/Modal';
import { Input } from '../components/UI/Input';
import { Badge } from '../components/UI/Badge';

export const Community: React.FC = () => {
  const { t } = useLanguage();
  const { user, signIn } = useAuth();
  const { config } = useConfig();
  const { showToast } = useUI();

  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('all');
  
  // Create Post State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [newPost, setNewPost] = useState<{title: string, content: string, category: PostCategory}>({
      title: '',
      content: '',
      category: 'general'
  });

  useEffect(() => {
    fetchPosts();
  }, [filter]);

  const fetchPosts = async () => {
    setLoading(true);
    const data = await CommunityService.getPosts(filter, undefined, config);
    setPosts(data);
    setLoading(false);
  };

  const handleLike = async (postId: string) => {
      if (!user) {
          showToast(t.community.loginToPost, 'warning');
          return;
      }
      await CommunityService.likePost(postId);
      // Optimistic update
      setPosts(prev => prev.map(p => p.id === postId ? { ...p, likes: p.likes + 1 } : p));
  };

  const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!user) return;
      
      setIsSubmitting(true);
      try {
          const created = await CommunityService.createPost(newPost, user, config);
          setPosts(prev => [created, ...prev]);
          setIsModalOpen(false);
          setNewPost({ title: '', content: '', category: 'general' });
          showToast("Post published!", 'success');
      } catch (e) {
          showToast("Failed to publish", 'error');
      } finally {
          setIsSubmitting(false);
      }
  };

  const getCategoryLabel = (cat: string) => {
      switch(cat) {
          case 'announcement': return t.community.filterAnnouncement;
          case 'support': return t.community.filterSupport;
          case 'showcase': return t.community.filterShowcase;
          default: return t.community.filterGeneral;
      }
  };

  const getCategoryColor = (cat: string) => {
      switch(cat) {
          case 'announcement': return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
          case 'support': return 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400';
          case 'showcase': return 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400';
          default: return 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-400';
      }
  };

  return (
    <div className="px-4 md:px-10 lg:px-40 py-10 min-h-screen bg-background animate-in fade-in duration-500">
      
      {/* Header Area */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-10">
          <div>
              <h1 className="text-3xl font-black text-text-main tracking-tight mb-2">
                  {t.community.title}
              </h1>
              <p className="text-text-muted">{t.community.subtitle}</p>
          </div>
          <Button 
            icon="edit_square" 
            onClick={() => user ? setIsModalOpen(true) : signIn()}
            className="shadow-xl shadow-primary/20"
          >
              {t.community.createPost}
          </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
          {/* Sidebar / Filters */}
          <div className="lg:col-span-1 space-y-6">
              <Card padding="p-2">
                  <div className="flex flex-col">
                      {[
                        { id: 'all', label: t.community.filterAll, icon: 'public' },
                        { id: 'announcement', label: t.community.filterAnnouncement, icon: 'campaign' },
                        { id: 'general', label: t.community.filterGeneral, icon: 'forum' },
                        { id: 'support', label: t.community.filterSupport, icon: 'help' },
                        { id: 'showcase', label: t.community.filterShowcase, icon: 'collections_bookmark' },
                      ].map(item => (
                          <button
                            key={item.id}
                            onClick={() => setFilter(item.id)}
                            className={`flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium transition-all text-left ${
                                filter === item.id 
                                ? 'bg-primary text-white shadow-md shadow-primary/20' 
                                : 'text-text-muted hover:bg-background hover:text-text-main'
                            }`}
                          >
                              <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
                              {item.label}
                          </button>
                      ))}
                  </div>
              </Card>

              <Card className="hidden lg:block bg-gradient-to-br from-primary/10 to-purple-500/10 border-primary/20">
                  <h3 className="font-bold text-primary mb-2 flex items-center gap-2">
                      <span className="material-symbols-outlined">verified</span>
                      Pro Tip
                  </h3>
                  <p className="text-sm text-text-muted">
                      Holders of <span className="font-mono text-primary">.niux</span> domains get a special badge in discussions!
                  </p>
              </Card>
          </div>

          {/* Main Feed */}
          <div className="lg:col-span-3 space-y-4">
              {loading ? (
                  <div className="text-center py-20">
                      <div className="size-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
                      <p className="text-text-muted">{t.common.loading}</p>
                  </div>
              ) : posts.length === 0 ? (
                  <div className="text-center py-20 bg-surface rounded-xl border border-dashed border-border">
                      <span className="material-symbols-outlined text-4xl text-text-muted mb-2">chat_bubble_outline</span>
                      <p className="text-text-muted">No discussions yet in this category.</p>
                  </div>
              ) : (
                  posts.map(post => (
                      <div key={post.id} className="group bg-surface border border-border rounded-xl p-6 hover:border-primary/50 transition-all hover:shadow-lg hover:shadow-primary/5">
                          {/* Post Meta */}
                          <div className="flex justify-between items-start mb-4">
                              <div className="flex items-center gap-3">
                                  <div className="size-10 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden border border-border">
                                      {post.authorAvatar ? (
                                          <img src={post.authorAvatar} alt={post.authorName} className="size-full object-cover" />
                                      ) : (
                                          <div className="size-full flex items-center justify-center font-bold text-text-muted">
                                              {post.authorName.charAt(0)}
                                          </div>
                                      )}
                                  </div>
                                  <div>
                                      <div className="font-bold text-text-main text-sm flex items-center gap-2">
                                          {post.authorName}
                                          {post.isPinned && (
                                              <span className="text-[10px] bg-red-100 text-red-600 px-1.5 rounded flex items-center gap-1">
                                                  <span className="material-symbols-outlined text-[12px]">push_pin</span>
                                                  {t.community.pinned}
                                              </span>
                                          )}
                                      </div>
                                      <div className="text-xs text-text-muted">
                                          {t.community.postedBy} {new Date(post.createdAt).toLocaleDateString()}
                                      </div>
                                  </div>
                              </div>
                              <span className={`text-[10px] px-2 py-1 rounded font-bold uppercase tracking-wider ${getCategoryColor(post.category)}`}>
                                  {getCategoryLabel(post.category)}
                              </span>
                          </div>

                          {/* Content */}
                          <h3 className="text-lg font-bold text-text-main mb-2 group-hover:text-primary transition-colors cursor-pointer">
                              {post.title}
                          </h3>
                          <p className="text-sm text-text-muted leading-relaxed line-clamp-3">
                              {post.content}
                          </p>

                          {/* Actions */}
                          <div className="flex items-center gap-4 mt-6 pt-4 border-t border-border/50">
                              <button 
                                onClick={() => handleLike(post.id)}
                                className="flex items-center gap-1.5 text-sm text-text-muted hover:text-red-500 transition-colors group/like"
                              >
                                  <span className="material-symbols-outlined text-[18px] group-hover/like:fill-current">favorite</span>
                                  {post.likes}
                              </button>
                              <button className="flex items-center gap-1.5 text-sm text-text-muted hover:text-primary transition-colors">
                                  <span className="material-symbols-outlined text-[18px]">chat_bubble</span>
                                  {post.commentCount}
                              </button>
                          </div>
                      </div>
                  ))
              )}
          </div>
      </div>

      {/* Create Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={t.community.createPost}
        size="lg"
      >
          <form onSubmit={handleSubmit} className="space-y-4">
              <Input 
                 label={t.community.formTitle}
                 value={newPost.title}
                 onChange={e => setNewPost({...newPost, title: e.target.value})}
                 required
                 placeholder="What's on your mind?"
              />
              
              <div>
                  <label className="text-sm font-bold text-text-muted mb-1.5 block">{t.community.formCategory}</label>
                  <div className="flex gap-2 flex-wrap">
                      {(['general', 'support', 'showcase'] as PostCategory[]).map(cat => (
                          <button
                            type="button"
                            key={cat}
                            onClick={() => setNewPost({...newPost, category: cat})}
                            className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${
                                newPost.category === cat 
                                ? 'bg-primary border-primary text-white' 
                                : 'bg-background border-border text-text-muted hover:border-gray-400'
                            }`}
                          >
                              {getCategoryLabel(cat)}
                          </button>
                      ))}
                  </div>
              </div>

              <div>
                  <label className="text-sm font-bold text-text-muted mb-1.5 block">{t.community.formContent}</label>
                  <textarea 
                      className="w-full bg-white dark:bg-[#111418] border border-gray-200 dark:border-[#283039] rounded-lg text-gray-900 dark:text-white focus:outline-none focus:border-[#137fec] focus:ring-1 focus:ring-[#137fec] transition-all p-3 text-sm min-h-[150px]"
                      value={newPost.content}
                      onChange={e => setNewPost({...newPost, content: e.target.value})}
                      required
                      placeholder="Share details..."
                  />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setIsModalOpen(false)}>
                      {t.common.cancel}
                  </Button>
                  <Button type="submit" isLoading={isSubmitting}>
                      {t.community.publish}
                  </Button>
              </div>
          </form>
      </Modal>
    </div>
  );
};