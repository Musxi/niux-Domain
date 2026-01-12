
import React, { useEffect, useState } from 'react';
import { CommunityService } from '../../services/communityService';
import { CommunityPost } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { useUI } from '../../contexts/UIContext';
import { Card } from '../UI/Card';
import { Badge } from '../UI/Badge';
import { Button } from '../UI/Button';

export const CommunityManagement: React.FC = () => {
  const { t } = useLanguage();
  const { showToast, confirm } = useUI();
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchPosts();
  }, []);

  const fetchPosts = async () => {
    setLoading(true);
    const data = await CommunityService.getPosts('all');
    setPosts(data);
    setLoading(false);
  };

  const handleDelete = async (post: CommunityPost) => {
    const confirmed = await confirm({
        title: "Delete Post?",
        message: `Are you sure you want to delete "${post.title}"? This cannot be undone.`,
        confirmText: "Delete",
        isDanger: true
    });

    if (confirmed) {
        await CommunityService.deletePost(post.id);
        setPosts(prev => prev.filter(p => p.id !== post.id));
        showToast("Post deleted successfully", "success");
    }
  };

  const handleTogglePin = async (post: CommunityPost) => {
      await CommunityService.togglePin(post.id);
      // Optimistic update
      setPosts(prev => prev.map(p => p.id === post.id ? { ...p, isPinned: !p.isPinned } : p));
      showToast(post.isPinned ? "Post unpinned" : "Post pinned to top", "success");
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
      <div className="flex justify-between items-center">
        <div>
           <h2 className="text-2xl font-bold text-text-main">{t.admin.communityManagement}</h2>
           <p className="text-text-muted mt-1">Moderate user discussions and announcements.</p>
        </div>
        <Button onClick={fetchPosts} variant="outline" icon="refresh">Refresh</Button>
      </div>

      <Card className="p-0 overflow-hidden">
        {loading ? (
             <div className="p-8 text-center text-text-muted">{t.common.loading}</div>
        ) : posts.length === 0 ? (
             <div className="p-16 text-center text-text-muted">
                 No posts found.
             </div>
        ) : (
            <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                    <thead className="text-text-muted bg-background/50 border-b border-border uppercase text-xs">
                    <tr>
                        <th className="px-6 py-4">Post Info</th>
                        <th className="px-6 py-4">Author</th>
                        <th className="px-6 py-4">Engagement</th>
                        <th className="px-6 py-4">Status</th>
                        <th className="px-6 py-4 text-right">Actions</th>
                    </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                        {posts.map(post => (
                            <tr key={post.id} className="hover:bg-surface/50 transition-colors">
                                <td className="px-6 py-4 max-w-sm">
                                    <div className="font-bold text-text-main mb-1 line-clamp-1" title={post.title}>{post.title}</div>
                                    <div className="text-xs text-text-muted line-clamp-1">{post.content}</div>
                                    <div className="mt-2">
                                        <Badge label={post.category} variant="neutral" />
                                    </div>
                                </td>
                                <td className="px-6 py-4">
                                    <div className="flex items-center gap-2">
                                        <div className="size-6 rounded-full bg-primary/10 flex items-center justify-center text-[10px] font-bold">
                                            {post.authorName.charAt(0)}
                                        </div>
                                        <span className="text-sm font-medium">{post.authorName}</span>
                                    </div>
                                    <div className="text-xs text-text-muted mt-1 ml-8">
                                        {new Date(post.createdAt).toLocaleDateString()}
                                    </div>
                                </td>
                                <td className="px-6 py-4 text-text-muted text-xs">
                                    <div className="flex gap-4">
                                        <span className="flex items-center gap-1"><span className="material-symbols-outlined text-sm">favorite</span> {post.likes}</span>
                                        <span className="flex items-center gap-1"><span className="material-symbols-outlined text-sm">chat</span> {post.commentCount}</span>
                                    </div>
                                </td>
                                <td className="px-6 py-4">
                                    {post.isPinned && <Badge label="Pinned" variant="warning" icon="push_pin" />}
                                </td>
                                <td className="px-6 py-4 text-right">
                                    <div className="flex items-center justify-end gap-2">
                                        <Button 
                                            size="sm" 
                                            variant="ghost" 
                                            icon={post.isPinned ? "push_pin" : "keep_public"}
                                            onClick={() => handleTogglePin(post)}
                                            className={post.isPinned ? "text-orange-500 bg-orange-50" : ""}
                                            title={post.isPinned ? "Unpin" : "Pin to top"}
                                        />
                                        <Button 
                                            size="sm" 
                                            variant="ghost" 
                                            icon="delete"
                                            onClick={() => handleDelete(post)}
                                            className="text-text-muted hover:text-red-500 hover:bg-red-50"
                                            title="Delete"
                                        />
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        )}
      </Card>
    </div>
  );
};
