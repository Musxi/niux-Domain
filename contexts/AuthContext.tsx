
import React, { createContext, useContext, useState, ReactNode, useEffect } from 'react';
import { useLogto } from '@logto/react';
import { User, Role, UserPlan } from '../types';
import { useUI } from './UIContext';
import { useConfig } from './ConfigContext';

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  role: Role;
  signIn: (email?: string) => void; 
  signOut: () => void;
  upgradeToPro: () => void;
  switchIdentity: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { config } = useConfig();
  const [user, setUser] = useState<User | null>(null);
  const [localLoading, setLocalLoading] = useState<boolean>(false);
  const [isHandlingCallback, setIsHandlingCallback] = useState(false);
  
  let logto: any = {};
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    logto = useLogto();
  } catch (e) {
    // Expected when LogtoProvider is missing (Local Mode)
  }

  const { 
    signIn: logtoSignIn, 
    signOut: logtoSignOut, 
    isAuthenticated: isLogtoAuthenticated, 
    fetchUserInfo,
    handleSignInCallback,
    isLoading: isLogtoLoading 
  } = logto;

  // Safe UI context access
  let showToast = (msg: string, type: any) => console.log(msg);
  try {
    const ui = useUI();
    showToast = ui.showToast;
  } catch (e) {}

  // 1. Handle Logto Callback
  useEffect(() => {
    if (config.authProvider === 'logto' && handleSignInCallback) {
      const isCallback = window.location.pathname === '/callback';
      if (isCallback) {
        const process = async () => {
          setIsHandlingCallback(true);
          try {
            await handleSignInCallback(window.location.href);
            window.history.replaceState({}, document.title, '/');
            showToast("Login successful", "success");
          } catch (e) {
            console.error("Logto callback error:", e);
            showToast("Login failed. Please try again.", "error");
          } finally {
            setIsHandlingCallback(false);
          }
        };
        process();
      }
    }
  }, [config.authProvider, handleSignInCallback]);

  // 2. Initialize User State
  useEffect(() => {
    const initAuth = async () => {
      if (isHandlingCallback) return;

      if (config.authProvider === 'logto' && isLogtoAuthenticated) {
        try {
          const userInfo = await fetchUserInfo();
          // Real backend would sync this user to DB here
          setUser({
            id: userInfo.sub,
            name: userInfo.name || userInfo.username || 'Logto User',
            email: userInfo.email || '',
            avatar: userInfo.picture,
            role: 'user', // Default, should be fetched from API
            plan: 'free' // Default
          });
        } catch (e) {
          console.error("Failed to fetch Logto user info", e);
        }
      } else if (config.authProvider === 'local') {
        const storedUser = localStorage.getItem('niux_mock_user');
        if (storedUser) {
          try {
            setUser(JSON.parse(storedUser));
          } catch (e) {}
        }
      }
    };
    initAuth();
  }, [config.authProvider, isLogtoAuthenticated, fetchUserInfo, isHandlingCallback]);

  // --- Logic Refactor: Identity Judgment ---
  const signIn = async (email?: string) => {
    if (config.authProvider === 'logto') {
      if (logtoSignIn) {
         logtoSignIn(config.logto.redirectUri);
      } else {
         showToast("Logto configuration error or not initialized", "error");
      }
    } else {
      // Local Mock Login Logic
      setLocalLoading(true);
      setTimeout(() => {
        // Backend Logic Simulation: Determine identity based on credentials
        const targetEmail = email || 'user@niux.com';
        let role: Role = 'user';
        let plan: UserPlan = 'free';

        if (targetEmail.includes('admin')) {
            role = 'admin';
            plan = 'pro';
        } else if (targetEmail.includes('pro')) {
            role = 'user';
            plan = 'pro';
        }

        const mockUser = generateMockUser(targetEmail, role, plan);
        setUser(mockUser);
        localStorage.setItem('niux_mock_user', JSON.stringify(mockUser));
        setLocalLoading(false);
        showToast(`Welcome back, ${mockUser.name}`, 'success');
      }, 800);
    }
  };

  const signOut = () => {
    if (config.authProvider === 'logto' && logtoSignOut) {
      logtoSignOut(window.location.origin);
    } else {
      setLocalLoading(true);
      setTimeout(() => {
        setUser(null);
        localStorage.removeItem('niux_mock_user');
        setLocalLoading(false);
        showToast('Signed out successfully', 'info');
      }, 500);
    }
  };

  const upgradeToPro = () => {
    if (user) {
      const updatedUser = { ...user, plan: 'pro' as const };
      setUser(updatedUser);
      if (config.authProvider === 'local') {
        localStorage.setItem('niux_mock_user', JSON.stringify(updatedUser));
      }
      showToast('Upgraded to Pro Plan!', 'success');
    }
  };

  const switchIdentity = () => {
    if (config.authProvider === 'logto') {
      showToast("Identity switching is disabled in Logto mode", "info");
      return;
    }
    // Simple toggle for quick dev testing
    if (user) {
        signIn(user.role === 'admin' ? 'user@niux.com' : (user.plan === 'free' ? 'pro@niux.com' : 'admin@niux.com'));
    }
  };

  const generateMockUser = (email: string, role: Role, plan: UserPlan) => {
    const name = email.split('@')[0];
    const capitalizedName = name.charAt(0).toUpperCase() + name.slice(1);
    
    return {
      id: `mock_${Math.random().toString(36).substr(2, 9)}`,
      name: `${capitalizedName} User`,
      email: email,
      avatar: `https://ui-avatars.com/api/?name=${name}&background=${role === 'admin' ? '000' : 'random'}&color=fff`,
      role: role, 
      plan: plan,
      walletAddress: '0x123...abc'
    };
  };

  const isLoading = config.authProvider === 'logto' ? (isLogtoLoading || isHandlingCallback) : localLoading;
  const role = user ? user.role : 'guest';

  return (
    <AuthContext.Provider value={{ 
      user, 
      isAuthenticated: !!user,
      isLoading: !!isLoading,
      role, 
      signIn, 
      signOut, 
      upgradeToPro,
      switchIdentity 
    }}>
      {isHandlingCallback && (
        <div className="fixed inset-0 z-[999] bg-surface flex flex-col items-center justify-center">
            <div className="size-10 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
            <p className="mt-4 text-text-muted font-bold">Verifying Secure Login...</p>
        </div>
      )}
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
