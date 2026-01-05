
import React, { createContext, useContext, useState, ReactNode, useEffect } from 'react';
import { useLogto } from '@logto/react';
import { User, Role } from '../types';
import { useUI } from './UIContext';
import { useConfig } from './ConfigContext';

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  role: Role;
  signIn: (targetRole?: Role) => void; 
  signOut: () => void;
  upgradeToPro: () => void;
  switchIdentity: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { config } = useConfig();
  const [user, setUser] = useState<User | null>(null);
  const [localLoading, setLocalLoading] = useState<boolean>(false);
  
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
    isLoading: isLogtoLoading 
  } = logto;

  // Safe UI context access
  let showToast = (msg: string, type: any) => console.log(msg);
  try {
    const ui = useUI();
    showToast = ui.showToast;
  } catch (e) {}

  useEffect(() => {
    const initAuth = async () => {
      if (config.authProvider === 'logto' && isLogtoAuthenticated) {
        try {
          const userInfo = await fetchUserInfo();
          setUser({
            id: userInfo.sub,
            name: userInfo.name || userInfo.username || 'Logto User',
            email: userInfo.email || '',
            avatar: userInfo.picture,
            role: 'user', 
            plan: 'free' 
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
  }, [config.authProvider, isLogtoAuthenticated, fetchUserInfo]);

  const signIn = async (targetRole: Role = 'user') => {
    if (config.authProvider === 'logto') {
      if (logtoSignIn) {
         logtoSignIn(config.logto.redirectUri);
      } else {
         showToast("Logto configuration error or not initialized", "error");
      }
    } else {
      setLocalLoading(true);
      setTimeout(() => {
        const mockUser = generateMockUser(targetRole, targetRole === 'admin' ? 'pro' : 'free');
        setUser(mockUser);
        localStorage.setItem('niux_mock_user', JSON.stringify(mockUser));
        setLocalLoading(false);
        showToast(`Welcome back, ${mockUser.name}`, 'success');
      }, 600);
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
    if (!user) return;
    
    setLocalLoading(true);
    let nextRole: Role = 'user';
    let nextPlan: 'free' | 'pro' = 'free';

    if (user.role === 'user' && user.plan === 'free') {
        nextRole = 'user'; nextPlan = 'pro';
    } else if (user.role === 'user' && user.plan === 'pro') {
        nextRole = 'admin'; nextPlan = 'pro';
    } else {
        nextRole = 'user'; nextPlan = 'free';
    }

    setTimeout(() => {
        const newUser = generateMockUser(nextRole, nextPlan);
        setUser(newUser);
        localStorage.setItem('niux_mock_user', JSON.stringify(newUser));
        setLocalLoading(false);
        const label = nextRole === 'admin' ? 'Admin' : (nextPlan === 'pro' ? 'Pro User' : 'Free User');
        showToast(`Switched identity to: ${label}`, 'success');
    }, 300);
  };

  const generateMockUser = (role: Role, plan: 'free' | 'pro') => {
    return {
      id: role === 'admin' ? 'sub_admin_999' : 'sub_logto_123',
      name: role === 'admin' ? 'Admin User' : (plan === 'pro' ? 'Pro User' : 'Demo User'),
      email: role === 'admin' ? 'admin@niux.com' : (plan === 'pro' ? 'pro@niux.com' : 'user@niux.com'),
      avatar: role === 'admin' 
        ? 'https://ui-avatars.com/api/?name=Admin+User&background=000&color=fff' 
        : (plan === 'pro' 
            ? 'https://ui-avatars.com/api/?name=Pro+User&background=8b5cf6&color=fff'
            : 'https://ui-avatars.com/api/?name=Demo+User&background=137fec&color=fff'),
      role: role, 
      plan: plan,
      walletAddress: '0x123...abc'
    };
  };

  const isLoading = config.authProvider === 'logto' ? isLogtoLoading : localLoading;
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
