
import React, { createContext, useContext, useState, ReactNode, useEffect } from 'react';
import { useLogto } from '@logto/react';
import { User, Role, UserPlan } from '../../types';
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
  canSwitchIdentity: boolean; // Exposed for UI to decide whether to show the button
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { config } = useConfig();
  const [user, setUser] = useState<User | null>(null);
  // Tracks if the ORIGINAL login session was an admin (Dev Mode only)
  const [isDevAdmin, setIsDevAdmin] = useState<boolean>(false);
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
          
          let detectedRole: Role = 'user';
          if (userInfo.roles && Array.isArray(userInfo.roles) && userInfo.roles.includes('admin')) {
            detectedRole = 'admin';
          }
          if (userInfo.email && userInfo.email.includes('admin')) {
            detectedRole = 'admin';
          }

          setUser({
            id: userInfo.sub,
            name: userInfo.name || userInfo.username || 'Logto User',
            email: userInfo.email || '',
            avatar: userInfo.picture,
            role: detectedRole, 
            plan: 'free'
          });
          // Logto doesn't support "Switch Identity" in this context, strict RBAC
          setIsDevAdmin(false); 

        } catch (e) {
          console.error("Failed to fetch Logto user info", e);
        }
      } else if (config.authProvider === 'local') {
        const storedUser = localStorage.getItem('niux_mock_user');
        const storedIsAdmin = localStorage.getItem('niux_is_dev_admin');
        if (storedUser) {
          try {
            setUser(JSON.parse(storedUser));
            setIsDevAdmin(storedIsAdmin === 'true');
          } catch (e) {}
        }
      }
    };
    initAuth();
  }, [config.authProvider, isLogtoAuthenticated, fetchUserInfo, isHandlingCallback]);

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
        const targetEmail = email || 'user@niux.com';
        let role: Role = 'user';
        let plan: UserPlan = 'free';

        // Determine permissions based on EMAIL (Initial Login)
        if (targetEmail.includes('admin')) {
            role = 'admin';
            plan = 'pro';
            setIsDevAdmin(true); // Grant Super Power
            localStorage.setItem('niux_is_dev_admin', 'true');
        } else {
            if (targetEmail.includes('pro')) plan = 'pro';
            setIsDevAdmin(false); // Regular user, no switching allowed
            localStorage.setItem('niux_is_dev_admin', 'false');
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
        setIsDevAdmin(false);
        localStorage.removeItem('niux_mock_user');
        localStorage.removeItem('niux_is_dev_admin');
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
    // Only available if AuthProvider is local AND the original session was Admin
    if (config.authProvider === 'logto' || !isDevAdmin) {
      showToast("Access Denied: You do not have permission to switch identities.", "error");
      return;
    }

    if (!user) return;
    
    setLocalLoading(true);

    // Toggle Logic: Admin -> User (Free) -> User (Pro) -> Admin
    // This allows the Admin to cycle through views
    
    let nextRole: Role = 'user';
    let nextPlan: UserPlan = 'free';
    let nextEmail = 'user@niux.com';

    if (user.role === 'admin') {
        // Switch to Free User
        nextRole = 'user';
        nextPlan = 'free';
        nextEmail = 'user@niux.com';
    } else if (user.role === 'user' && user.plan === 'free') {
        // Switch to Pro User
        nextRole = 'user';
        nextPlan = 'pro';
        nextEmail = 'pro@niux.com';
    } else {
        // Switch back to Admin
        nextRole = 'admin';
        nextPlan = 'pro';
        nextEmail = 'admin@niux.com';
    }

    setTimeout(() => {
        const newUser = generateMockUser(nextEmail, nextRole, nextPlan);
        setUser(newUser);
        // Note: We DO NOT update 'niux_is_dev_admin' here, preserving the ability to switch again.
        localStorage.setItem('niux_mock_user', JSON.stringify(newUser));
        setLocalLoading(false);
        
        const label = nextRole === 'admin' ? 'Admin' : (nextPlan === 'pro' ? 'Pro User' : 'Free User');
        showToast(`Switched view to: ${label}`, 'info');
    }, 500);
  };

  const generateMockUser = (email: string, role: Role, plan: UserPlan) => {
    const name = email.split('@')[0];
    const capitalizedName = name.charAt(0).toUpperCase() + name.slice(1);
    
    return {
      id: role === 'admin' ? 'u_admin_999' : 'u_mock_123',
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

  // Computed property for UI
  const canSwitchIdentity = config.authProvider === 'local' && isDevAdmin;

  return (
    <AuthContext.Provider value={{ 
      user, 
      isAuthenticated: !!user,
      isLoading: !!isLoading,
      role, 
      signIn, 
      signOut, 
      upgradeToPro,
      switchIdentity,
      canSwitchIdentity 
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
