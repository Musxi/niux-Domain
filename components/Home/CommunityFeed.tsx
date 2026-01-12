
import React, { useEffect, useState } from 'react';
import { CommunityService } from '../../services/communityService';
import { CommunityPost, ViewType } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { Button } from '../UI/Button';
import { Card } from '../UI/Card';

interface CommunityFeedProps {
    onNavigate: (view: ViewType) => void;
}

export const CommunityFeed: React.FC<CommunityFeedProps> = ({ onNavigate }) => {
  const { t } = useLanguage();
  const [posts, setPosts] = useState<CommunityPost[]>([]);

  useEffect(() => {
    // Fetch top 3 posts
    CommunityService.getPosts('all', 3).then(setPosts);
  }, []);

  if (posts.length === 0) return null;

  return (
    <div className="px-4 md:px-10 lg:px-40 py-16 bg-background">
      <div className="max-w-[1200px] mx-auto">
        <div className="flex justify-between items-end mb-8">
            <div>
                <h2 className="text-2xl font-bold text-text-main mb-2 flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary">forum</span>
                    {t.home.communityUpdates}
                </h2>
                <p className="text-text-muted text-sm">{t.home.communityDesc}</p>
            </div>
            <Button variant="ghost" onClick={() => onNavigate('community')} className="font-bold">
                {t.common.viewAll} <span className="material-symbols-outlined ml-1 text-sm">arrow_forward</span>
            </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {posts.map(post => (
                <Card key={post.id} padding="p-5" className="hover:border-primary/50 transition-colors group cursor-pointer h-full flex flex-col">
                    <div className="flex items-center gap-2 mb-3">
                        <span className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase tracking-wider ${
                            post.category === 'announcement' ? 'bg-red-100 text-red-600' : 'bg-gray-100 text-gray-600'
                        }`}>
                            {post.category}
                        </span>
                        {post.isPinned && (
                            <span className="material-symbols-outlined text-[14px] text-orange-500" title="Pinned">push_pin</span>
                        )}
                        <span className="text-xs text-text-muted ml-auto">
                            {new Date(post.createdAt).toLocaleDateString()}
                        </span>
                    </div>

                    <h3 className="font-bold text-lg text-text-main mb-2 line-clamp-1 group-hover:text-primary transition-colors">
                        {post.title}
                    </h3>
                    <p className="text-sm text-text-muted line-clamp-2 mb-4 flex-1">
                        {post.content}
                    </p>

                    <div className="flex items-center justify-between pt-4 border-t border-border mt-auto">
                        <div className="flex items-center gap-2">
                            <div className="size-6 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-[10px] overflow-hidden">
                                {post.authorAvatar ? <img src={post.authorAvatar} className="size-full object-cover" /> : post.authorName[0]}
                            </div>
                            <span className="text-xs font-medium text-text-main">{post.authorName}</span>
                        </div>
                        <div className="flex gap-3 text-text-muted text-xs">
                             <span className="flex items-center gap-1"><span className="material-symbols-outlined text-[14px]">favorite</span> {post.likes}</span>
                             <span className="flex items-center gap-1"><span className="material-symbols-outlined text-[14px]">chat_bubble</span> {post.commentCount}</span>
                        </div>
                    </div>
                </Card>
            ))}
        </div>
      </div>
    </div>
  );
};
