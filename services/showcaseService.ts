
import { ShowcaseItem, ShowcaseStatus, SystemConfig } from "../types";
import { MOCK_SHOWCASE } from "../constants";

// Maintain a local mutable state to simulate DB persistence during the SPA session
let _internalShowcaseItems: ShowcaseItem[] = [...MOCK_SHOWCASE];

/**
 * Service to manage "Showcase" / Ecosystem items.
 * Handles user submissions and admin reviews.
 */
export const ShowcaseService = {
  
  /**
   * Public: Get only approved items for Home Page
   */
  getApprovedItems: async (config?: SystemConfig): Promise<ShowcaseItem[]> => {
    // In real D1 impl: fetch('/api/showcase?status=approved')
    await new Promise(resolve => setTimeout(resolve, 300));
    return _internalShowcaseItems.filter(item => item.status === 'approved');
  },

  /**
   * Admin: Get all items (pending/approved/rejected)
   */
  getAllItems: async (config?: SystemConfig): Promise<ShowcaseItem[]> => {
    await new Promise(resolve => setTimeout(resolve, 300));
    return [..._internalShowcaseItems];
  },

  /**
   * User: Submit a new site (Simulated)
   */
  submitSite: async (data: Partial<ShowcaseItem>, config?: SystemConfig): Promise<boolean> => {
    await new Promise(resolve => setTimeout(resolve, 800));
    
    const newItem: ShowcaseItem = {
      id: `s_${Date.now()}`,
      domain: data.domain || '',
      title: data.title || 'New Submission',
      description: data.description || '',
      imageUrl: data.imageUrl || 'https://via.placeholder.com/400x300',
      ownerId: 'u_guest',
      status: 'pending',
      submittedAt: new Date().toISOString().split('T')[0],
      tags: data.tags || []
    };

    _internalShowcaseItems.push(newItem);
    console.log("Submitting site:", newItem);
    return true;
  },

  /**
   * Admin: Add new site (Admin Dashboard)
   */
  addSite: async (data: Partial<ShowcaseItem>): Promise<ShowcaseItem> => {
    await new Promise(resolve => setTimeout(resolve, 400));
    
    const newItem: ShowcaseItem = {
      id: `s_${Date.now()}`,
      domain: data.domain || '',
      title: data.title || 'Untitled',
      description: data.description || '',
      imageUrl: data.imageUrl || '',
      ownerId: 'admin',
      status: data.status || 'pending',
      submittedAt: new Date().toISOString().split('T')[0],
      tags: data.tags || []
    };
    
    _internalShowcaseItems.push(newItem);
    return newItem;
  },

  /**
   * Admin: Update site
   */
  updateSite: async (id: string, data: Partial<ShowcaseItem>): Promise<boolean> => {
    await new Promise(resolve => setTimeout(resolve, 400));
    const idx = _internalShowcaseItems.findIndex(i => i.id === id);
    if (idx !== -1) {
      _internalShowcaseItems[idx] = { ..._internalShowcaseItems[idx], ...data };
      return true;
    }
    return false;
  },

  /**
   * Admin: Delete site
   */
  deleteSite: async (id: string): Promise<boolean> => {
     await new Promise(resolve => setTimeout(resolve, 300));
     _internalShowcaseItems = _internalShowcaseItems.filter(i => i.id !== id);
     return true;
  },

  /**
   * Admin: Review (Approve/Reject shortcut)
   */
  reviewSite: async (id: string, status: ShowcaseStatus, config?: SystemConfig): Promise<boolean> => {
    return ShowcaseService.updateSite(id, { status });
  }
};
