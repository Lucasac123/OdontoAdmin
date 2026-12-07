import React, { createContext, useContext, useEffect, useState } from 'react';
import { db, isTransientFirebaseNetworkError } from '../firebase';
import { doc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { useAuth } from './AuthContext';
import { buildManifestPayload, detectLogoMimeType } from '../utils/logoUtils';

type Theme = 'light' | 'dark' | 'system';

const getSystemTheme = (): 'light' | 'dark' =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  resolvedTheme: 'light' | 'dark';
  accentColor: string;
  setAccentColor: (color: string) => void;
  colorHistory: string[];
  customLogo: string | null;
  setCustomLogo: (logo: string | null) => Promise<void>;
  resetToDefaults: () => void;
}

const DEFAULT_ACCENT = '#9a4a17';
export const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [theme, setThemeState] = useState<Theme>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('theme');
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved as Theme;
    }
    return 'light';
  });

  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(getSystemTheme);
  const resolvedTheme: 'light' | 'dark' = theme === 'system' ? systemTheme : theme;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemTheme(mq.matches ? 'dark' : 'light');
    const handler = (e: MediaQueryListEvent) => setSystemTheme(e.matches ? 'dark' : 'light');
    if (mq.addEventListener) {
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    }
    mq.addListener(handler);
    return () => mq.removeListener(handler);
  }, []);

  useEffect(() => {
    localStorage.setItem('theme', theme);
  }, [theme]);
  const [accentColor, setAccentColorState] = useState<string>(() => {
    const saved = localStorage.getItem('accentColor');
    if (saved === '#af571b') {
      localStorage.setItem('accentColor', DEFAULT_ACCENT);
      return DEFAULT_ACCENT;
    }
    return saved || DEFAULT_ACCENT;
  });
  const [colorHistory, setColorHistory] = useState<string[]>(() => {
    const saved = localStorage.getItem('colorHistory');
    return saved ? JSON.parse(saved) : [];
  });
  const [customLogo, setCustomLogoState] = useState<string | null>(() => {
    return localStorage.getItem('customLogo');
  });

  // Sync settings with Firestore when user logs in
  useEffect(() => {
    if (!user) return;

    const userRef = doc(db, 'users', user.uid);
    const unsubscribe = onSnapshot(userRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data.accentColor) {
          const resolvedAccent = data.accentColor === '#af571b' ? DEFAULT_ACCENT : data.accentColor;
          setAccentColorState(resolvedAccent);
          localStorage.setItem('accentColor', resolvedAccent);
        }
        if (data.colorHistory) {
          setColorHistory(data.colorHistory);
          localStorage.setItem('colorHistory', JSON.stringify(data.colorHistory));
        }
        if (data.customLogo !== undefined) {
          setCustomLogoState(data.customLogo || null);
          try {
            if (data.customLogo) {
              localStorage.setItem('customLogo', data.customLogo);
            } else {
              localStorage.removeItem('customLogo');
            }
          } catch {
            // Ignore storage quota errors
          }
        }
      }
    }, (error) => {
      // Be quiet about offline/unavailable/auth-network errors for theme settings
      if (!isTransientFirebaseNetworkError(error)) {
        console.error("Error fetching theme settings:", error);
      }
    });

    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    const root = window.document.documentElement;
    
    // Theme classes
    root.classList.remove('light', 'dark');
    root.classList.add(resolvedTheme);
    root.style.colorScheme = resolvedTheme;

    // Color variables
    root.style.setProperty('--accent', accentColor);
    
    // Hex to RGB for translucent colors
    const hexToRgb = (hex: string) => {
      const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
      return result ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16)
      } : null;
    };

    // Helper to blend color with white for pastel effect
    const getPastel = (hex: string, mix: number) => {
      const rgb = hexToRgb(hex);
      if (!rgb) return hex;
      const r = Math.round(rgb.r * (1 - mix) + 255 * mix);
      const g = Math.round(rgb.g * (1 - mix) + 255 * mix);
      const b = Math.round(rgb.b * (1 - mix) + 255 * mix);
      return "#" + (0x1000000 + (r << 16) + (g << 8) + b).toString(16).slice(1);
    };

    // Variations for gradients and shadows
    const adjustColor = (hex: string, percent: number) => {
      const num = parseInt(hex.replace("#", ""), 16),
        amt = Math.round(2.55 * percent),
        R = (num >> 16) + amt,
        G = (num >> 8 & 0x00FF) + amt,
        B = (num & 0x0000FF) + amt;
      return "#" + (0x1000000 + (R < 255 ? R < 0 ? 0 : R : 255) * 0x10000 + (G < 255 ? G < 0 ? 0 : G : 255) * 0x100 + (B < 255 ? B < 0 ? 0 : B : 255)).toString(16).slice(1);
    };

    const rgb = hexToRgb(accentColor);
    if (rgb) {
      root.style.setProperty('--accent-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`);
    }

    // Generate full spectral scale with pastel light tones
    root.style.setProperty('--accent-50', getPastel(accentColor, 0.95));   // Ultra soft pastel
    root.style.setProperty('--accent-100', getPastel(accentColor, 0.85));  // Soft pastel
    root.style.setProperty('--accent-200', getPastel(accentColor, 0.70));  // Light pastel
    root.style.setProperty('--accent-300', getPastel(accentColor, 0.54));  // Muted pastel
    root.style.setProperty('--accent-400', resolvedTheme === 'dark' ? getPastel(accentColor, 0.44) : getPastel(accentColor, 0.22));  // Warm gradient & dark contrast
    root.style.setProperty('--accent-500', accentColor);                   // Base
    
    if (resolvedTheme === 'dark') {
      root.style.setProperty('--accent-600', accentColor); // Keeps AA contrast with white button text
      root.style.setProperty('--accent-700', adjustColor(accentColor, -12)); // Hover / Deep
      root.style.setProperty('--accent-800', adjustColor(accentColor, -25)); // Dark
      root.style.setProperty('--accent-900', adjustColor(accentColor, -35)); // Ultra dark
    } else {
      root.style.setProperty('--accent-600', adjustColor(accentColor, -10)); // Hover
      root.style.setProperty('--accent-700', adjustColor(accentColor, -22)); // Deep
      root.style.setProperty('--accent-800', adjustColor(accentColor, -38)); // Dark
      root.style.setProperty('--accent-900', adjustColor(accentColor, -52)); // Ultra dark
    }

    // Compatibility variables
    root.style.setProperty('--accent-hover', resolvedTheme === 'dark' ? adjustColor(accentColor, -12) : adjustColor(accentColor, -10));
    root.style.setProperty('--accent-light', getPastel(accentColor, 0.60));
    root.style.setProperty('--accent-dark', adjustColor(accentColor, -30));
    root.style.setProperty('--accent-soft', resolvedTheme === 'dark' ? `rgba(${rgb?.r}, ${rgb?.g}, ${rgb?.b}, 0.15)` : `rgba(${rgb?.r}, ${rgb?.g}, ${rgb?.b}, 0.08)`);
    root.style.setProperty('--accent-glow', `rgba(${rgb?.r}, ${rgb?.g}, ${rgb?.b}, 0.04)`);

    const themeColorMeta = document.querySelector("meta[name='theme-color']") as HTMLMetaElement | null;
    if (themeColorMeta) {
      themeColorMeta.content = resolvedTheme === 'dark' ? '#121110' : '#f6f4f0';
    }
    
    localStorage.setItem('accentColor', accentColor);
  }, [resolvedTheme, accentColor]);

  useEffect(() => {
    // Dynamically update manifest and favicon when customLogo or accentColor changes
    if (typeof document === 'undefined') return;

    const iconUrl = customLogo || '/icon-192.png';
    const iconMime = detectLogoMimeType(customLogo);

    const iconLink = document.querySelector("link[rel='icon']") as HTMLLinkElement | null;
    if (iconLink) {
      iconLink.href = iconUrl;
      iconLink.type = iconMime;
    }

    const appleLink = document.querySelector("link[rel='apple-touch-icon']") as HTMLLinkElement | null;
    if (appleLink) appleLink.href = iconUrl;

    // Remove static manifest links (e.g. vite-plugin-pwa) so #dynamic-manifest stays authoritative
    document.querySelectorAll("link[rel='manifest']:not(#dynamic-manifest)").forEach((el) => {
      el.parentNode?.removeChild(el);
    });

    const manifestPayload = buildManifestPayload(customLogo, accentColor, window.location.origin);
    const manifestBlob = new Blob([JSON.stringify(manifestPayload)], {
      type: 'application/manifest+json',
    });
    const manifestUrl = URL.createObjectURL(manifestBlob);

    let manifestLink = document.getElementById('dynamic-manifest') as HTMLLinkElement | null;
    if (manifestLink) {
      manifestLink.href = manifestUrl;
    } else {
      manifestLink = document.createElement('link');
      manifestLink.rel = 'manifest';
      manifestLink.id = 'dynamic-manifest';
      manifestLink.href = manifestUrl;
      document.head.appendChild(manifestLink);
    }

    return () => {
      URL.revokeObjectURL(manifestUrl);
    };
  }, [customLogo, accentColor]);

  const setTheme = (newTheme: Theme) => {
    setThemeState(newTheme);
  };

  const setAccentColor = async (color: string) => {
    const normalizedColor = color.toLowerCase();
    setAccentColorState(normalizedColor);
    
    // Update history
    setColorHistory(prev => {
      const filtered = prev.filter(c => c !== normalizedColor);
      const next = [normalizedColor, ...filtered].slice(0, 6);
      localStorage.setItem('colorHistory', JSON.stringify(next));
      return next;
    });

    if (user) {
      try {
        const userRef = doc(db, 'users', user.uid);
        await updateDoc(userRef, { 
          accentColor: normalizedColor,
          colorHistory: [normalizedColor, ...colorHistory.filter(c => c !== normalizedColor)].slice(0, 6)
        });
      } catch (e) {
        console.error("Error saving accent color:", e);
      }
    }
  };

  const setCustomLogo = async (logo: string | null) => {
    const previousLogo = customLogo;
    setCustomLogoState(logo);
    try {
      if (logo) {
        localStorage.setItem('customLogo', logo);
      } else {
        localStorage.removeItem('customLogo');
      }
    } catch {
      // Ignore storage quota errors
    }

    if (user) {
      const userRef = doc(db, 'users', user.uid);
      const writePromise = setDoc(userRef, { customLogo: logo }, { merge: true });

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        writePromise.catch((e) => console.warn('Deferred custom logo sync failed:', e));
        return;
      }

      try {
        const timeoutSentinel = Symbol('timeout');
        const result = await Promise.race([
          writePromise,
          new Promise<typeof timeoutSentinel>((resolve) =>
            setTimeout(() => resolve(timeoutSentinel), 6000)
          ),
        ]);
        if (result === timeoutSentinel) {
          console.warn('Firestore custom logo sync timed out; keeping local logo while queued.');
          writePromise.catch((e) => console.warn('Background custom logo sync failed:', e));
        }
      } catch (e) {
        // Roll back optimistic state on explicit Firestore rejection (e.g., permission or payload error)
        setCustomLogoState(previousLogo);
        try {
          if (previousLogo) {
            localStorage.setItem('customLogo', previousLogo);
          } else {
            localStorage.removeItem('customLogo');
          }
        } catch {
          // Ignore storage quota errors
        }
        console.error("Error saving custom logo:", e);
        throw e;
      }
    }
  };

  const resetToDefaults = async () => {
    setAccentColorState(DEFAULT_ACCENT);
    setCustomLogoState(null);
    localStorage.setItem('accentColor', DEFAULT_ACCENT);
    localStorage.removeItem('customLogo');

    if (user) {
      try {
        const userRef = doc(db, 'users', user.uid);
        await setDoc(
          userRef,
          {
            accentColor: DEFAULT_ACCENT,
            customLogo: null,
          },
          { merge: true }
        );
      } catch (e) {
        console.error("Error resetting defaults:", e);
      }
    }
  };

  return (
    <ThemeContext.Provider value={{ 
      theme, 
      setTheme, 
      resolvedTheme, 
      accentColor, 
      setAccentColor, 
      colorHistory,
      customLogo,
      setCustomLogo,
      resetToDefaults
    }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
