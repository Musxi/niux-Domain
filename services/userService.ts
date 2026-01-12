
import { DomainListing, User, LogtoConfig, D1Config } from "../types";
import { MOCK_ALL_DOMAINS } from "../constants";

export const UserService = {
  /**
   * Get domains owned by a specific user
   */
  getUserDomains: async (userId: string): Promise<DomainListing[]> => {
    await new Promise(resolve => setTimeout(resolve, 400));
    return MOCK_ALL_DOMAINS.filter(d => d.ownerId === userId);
  },

  /**
   * ADMIN ONLY: Get list of all registered users
   */
  getUsersList: async (): Promise<User[]> => {
    await new Promise(resolve => setTimeout(resolve, 400));
    // Mock data
    return [
      { id: 'u_1', name: 'Alice', email: 'alice@example.com', role: 'user', plan: 'free', walletAddress: '0x123...aa' },
      { id: 'u_2', name: 'Bob', email: 'bob@example.com', role: 'user', plan: 'pro', walletAddress: '0x456...bb' },
      { id: 'u_3', name: 'Charlie', email: 'charlie@example.com', role: 'user', plan: 'free', walletAddress: '0x789...cc' },
    ];
  },

  /**
   * ADMIN ONLY: Update a user profile
   * This updates the business logic layer (D1), not necessarily the Logto Identity
   */
  updateUser: async (userId: string, data: Partial<User>): Promise<boolean> => {
      console.log(`[UserService] Updating user ${userId}:`, data);
      await new Promise(resolve => setTimeout(resolve, 600));
      // In real implementation: 
      // await fetch(`/api/users/${userId}`, { method: 'PUT', body: JSON.stringify(data) })
      return true;
  },

  /**
   * ADMIN ONLY: Delete a user
   */
  deleteUser: async (userId: string): Promise<boolean> => {
    await new Promise(resolve => setTimeout(resolve, 600));
    console.log(`User ${userId} deleted.`);
    return true;
  },

  /**
   * ADMIN ONLY: Update system config
   */
  updateSystemConfig: async (config: any): Promise<boolean> => {
    console.log("Updating system config:", config);
    await new Promise(resolve => setTimeout(resolve, 500));
    return true;
  },

  /**
   * Test Logto Connection
   * Checks if the OIDC discovery endpoint is reachable
   */
  testLogtoConnection: async (config: LogtoConfig): Promise<{ success: boolean; message: string }> => {
    if (!config.endpoint) return { success: false, message: "Endpoint is empty" };
    
    const cleanEndpoint = config.endpoint.endsWith('/') ? config.endpoint.slice(0, -1) : config.endpoint;
    try {
      const res = await fetch(`${cleanEndpoint}/oidc/.well-known/openid-configuration`);
      if (res.ok) {
        return { success: true, message: "Logto OIDC endpoint reachable" };
      }
      return { success: false, message: `Failed with status: ${res.status}` };
    } catch (e: any) {
      return { success: false, message: e.message || "Network Error" };
    }
  },

  /**
   * Test D1 Connection
   * Tries to fetch domain list from the worker
   */
  testD1Connection: async (config: D1Config): Promise<{ success: boolean; message: string }> => {
    if (!config.apiBaseUrl) return { success: false, message: "API URL is empty" };

    const cleanBase = config.apiBaseUrl.endsWith('/') ? config.apiBaseUrl.slice(0, -1) : config.apiBaseUrl;
    try {
      // Try to fetch 1 item to minimize load
      const res = await fetch(`${cleanBase}/api/domains?query=test&limit=1`);
      
      if (res.ok) {
        // Double check if it returned JSON
        const data = await res.json();
        if (Array.isArray(data)) {
           return { success: true, message: `Connected! Found ${data.length} records.` };
        }
        return { success: false, message: "Connected, but returned invalid data format." };
      }
      
      const errText = await res.text();
      return { success: false, message: `API Error (${res.status}): ${errText.slice(0, 50)}...` };
    } catch (e: any) {
       return { success: false, message: e.message || "Network Error (CORS or Offline)" };
    }
  }
};
