
import { CommunityPost, SystemConfig, User } from "../types";
import { MOCK_POSTS } from "../constants";

// Local mutable state for mock
let _internalPosts = [...MOCK_POSTS];

export const CommunityService = {
  /**
   * Get all posts
   */
  getPosts: async (category?: string, limit?: number, config?: SystemConfig): Promise<CommunityPost[]> => {
    // In D1: fetch('/api/community/posts')
    await new Promise(resolve => setTimeout(resolve, 400));
    
    let posts = [..._internalPosts];
    if (category && category !== 'all') {
        posts = posts.filter(p => p.category === category);
    }
    
    // Sort by pinned, then date
    posts.sort((a, b) => {
        if (a.isPinned && !b.isPinned) return -1;
        if (!a.isPinned && b.isPinned) return 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    if (limit && limit > 0) {
        return posts.slice(0, limit);
    }
    return posts;
  },

  /**
   * Create a new post
   */
  createPost: async (postData: Partial<CommunityPost>, user: User, config?: SystemConfig): Promise<CommunityPost> => {
    await new Promise(resolve => setTimeout(resolve, 600));

    const newPost: CommunityPost = {
        id: `p_${Date.now()}`,
        authorId: user.id,
        authorName: user.name,
        authorAvatar: user.avatar,
        title: postData.title || 'Untitled',
        content: postData.content || '',
        category: postData.category || 'general',
        likes: 0,
        commentCount: 0,
        createdAt: new Date().toISOString(),
        isPinned: false
    };

    _internalPosts.unshift(newPost);
    return newPost;
  },

  /**
   * Like a post
   */
  likePost: async (postId: string): Promise<boolean> => {
      const post = _internalPosts.find(p => p.id === postId);
      if (post) {
          post.likes += 1;
          return true;
      }
      return false;
  },

  /**
   * ADMIN: Delete a post
   */
  deletePost: async (postId: string): Promise<boolean> => {
      await new Promise(resolve => setTimeout(resolve, 300));
      _internalPosts = _internalPosts.filter(p => p.id !== postId);
      return true;
  },

  /**
   * ADMIN: Toggle Pin status
   */
  togglePin: async (postId: string): Promise<boolean> => {
      await new Promise(resolve => setTimeout(resolve, 300));
      const post = _internalPosts.find(p => p.id === postId);
      if (post) {
          post.isPinned = !post.isPinned;
          return true;
      }
      return false;
  }
};
