import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { db, isTransientFirebaseNetworkError } from '../firebase';
import { doc, setDoc, updateDoc, deleteDoc, onSnapshot } from 'firebase/firestore';
import { useAuth } from './AuthContext';
import {
  LogoHistoryEntry,
  PwaIconBundle,
  buildPwaIconUrl,
  buildPwaManifestUrl,
  formatPwaShortName,
  generatePwaIconBundleFromDataUrl,
  pushLogoHistoryEntry,
} from '../utils/logoUtils';

type Theme = 'light' | 'dark' | 'system';
export type PwaSyncStatus = 'idle' | 'syncing' | 'synced' | 'local-only';

const getSystemTheme = (): 'light' | 'dark' =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';

export interface SaveLogoOptions {
  pwaBundle?: PwaIconBundle;
  label?: string;
  maskableBgHex?: string;
}

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  resolvedTheme: 'light' | 'dark';
  accentColor: string;
  setAccentColor: (color: string) => void;
  colorHistory: string[];
  customLogo: string | null;
  customLogoDark: string | null;
  customLogoHorizontal: string | null;
  brandAppName: string;
  pdfWatermarkEnabled: boolean;
  logoHistory: LogoHistoryEntry[];
  pwaBrandId: string | null;
  pwaBrandVersion: string | null;
  pwaSyncStatus: PwaSyncStatus;
  setCustomLogo: (logo: string | null, options?: SaveLogoOptions) => Promise<void>;
  setCustomLogoDark: (logo: string | null) => Promise<void>;
  setCustomLogoHorizontal: (logo: string | null) => Promise<void>;
  setBrandAppName: (name: string) => Promise<void>;
  setPdfWatermarkEnabled: (enabled: boolean) => Promise<void>;
  restoreLogoFromHistory: (entry: LogoHistoryEntry) => Promise<void>;
  deleteLogoHistoryEntry: (id: string) => Promise<void>;
  resetToDefaults: () => void;
}

const DEFAULT_ACCENT = '#9a4a17';
const DEFAULT_BG = '#f6f4f0';
export const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

function safeLocalGet(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeLocalSet(key: string, value: string | null) {
  try {
    if (typeof window === 'undefined') return;
    if (value === null || value === undefined || value === '') {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function safeParseHistory(raw: string | null): LogoHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === 'string' && typeof item.logoUrl === 'string')
      .slice(0, 5);
  } catch {
    return [];
  }
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [theme, setThemeState] = useState<Theme>(() => {
    const saved = safeLocalGet('theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved as Theme;
    return 'light';
  });

  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(getSystemTheme);
  const resolvedTheme: 'light' | 'dark' = theme === 'system' ? systemTheme : theme;

  const [accentColor, setAccentColorState] = useState<string>(() => {
    const saved = safeLocalGet('accentColor');
    if (saved === '#af571b') {
      safeLocalSet('accentColor', DEFAULT_ACCENT);
      return DEFAULT_ACCENT;
    }
    return saved || DEFAULT_ACCENT;
  });

  const [colorHistory, setColorHistory] = useState<string[]>(() => {
    const saved = safeLocalGet('colorHistory');
    try {
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [customLogo, setCustomLogoState] = useState<string | null>(() => safeLocalGet('customLogo'));
  const [customLogoDark, setCustomLogoDarkState] = useState<string | null>(() =>
    safeLocalGet('customLogoDark')
  );
  const [customLogoHorizontal, setCustomLogoHorizontalState] = useState<string | null>(() =>
    safeLocalGet('customLogoHorizontal')
  );
  const [brandAppName, setBrandAppNameState] = useState<string>(
    () => safeLocalGet('brandAppName') || ''
  );
  const [pdfWatermarkEnabled, setPdfWatermarkEnabledState] = useState<boolean>(
    () => safeLocalGet('pdfWatermarkEnabled') === 'true'
  );
  const [logoHistory, setLogoHistoryState] = useState<LogoHistoryEntry[]>(() =>
    safeParseHistory(safeLocalGet('logoHistory'))
  );
  const [pwaBrandId, setPwaBrandIdState] = useState<string | null>(() =>
    safeLocalGet('pwaBrandId')
  );
  const [pwaBrandVersion, setPwaBrandVersionState] = useState<string | null>(() =>
    safeLocalGet('pwaBrandVersion')
  );
  const [pwaSyncStatus, setPwaSyncStatus] = useState<PwaSyncStatus>(() =>
    safeLocalGet('pwaBrandId') ? 'synced' : 'idle'
  );

  // Track latest pwaBundle in ref so brandAppName / accentColor updates can update pwa_branding cleanly
  const lastPwaBundleRef = useRef<PwaIconBundle | null>(null);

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
    safeLocalSet('theme', theme);
  }, [theme]);

  // Helper: sync public non-PII pwa_branding/{uid} document so HTTPS /api/pwa-manifest & /api/pwa-icon work on Android/iOS/Desktop
  const syncPublicPwaBrandingDoc = async (params: {
    uid: string;
    logoDataUrl: string;
    appName: string;
    themeColor: string;
    bundle?: PwaIconBundle | null;
    maskableBgHex?: string;
  }): Promise<string | null> => {
    setPwaSyncStatus('syncing');
    try {
      const resolvedBundle =
        params.bundle ||
        (await generatePwaIconBundleFromDataUrl(
          params.logoDataUrl,
          params.maskableBgHex || DEFAULT_BG
        ));
      lastPwaBundleRef.current = resolvedBundle;

      const version = String(Date.now());
      const cleanAppName = (params.appName || '').trim().slice(0, 60) || 'OdontoAdmin';
      const cleanShortName = formatPwaShortName(cleanAppName, 'OdontoAdmin');
      const cleanTheme = /^#[0-9a-fA-F]{6}$/.test(params.themeColor)
        ? params.themeColor.toLowerCase()
        : DEFAULT_ACCENT;

      const brandingRef = doc(db, 'pwa_branding', params.uid);
      await setDoc(brandingRef, {
        id: params.uid,
        dentistId: params.uid,
        appName: cleanAppName,
        shortName: cleanShortName,
        themeColor: cleanTheme,
        backgroundColor: DEFAULT_BG,
        icon192Png: resolvedBundle.icon192Png,
        icon512Png: resolvedBundle.icon512Png,
        maskable512Png: resolvedBundle.maskable512Png,
        version,
        updatedAt: new Date().toISOString(),
      });

      setPwaBrandIdState(params.uid);
      setPwaBrandVersionState(version);
      safeLocalSet('pwaBrandId', params.uid);
      safeLocalSet('pwaBrandVersion', version);
      setPwaSyncStatus('synced');
      return version;
    } catch (err) {
      console.warn('PWA branding HTTPS sync fallback to local-only:', err);
      setPwaSyncStatus('local-only');
      return null;
    }
  };

  // Sync settings with Firestore when user logs in
  useEffect(() => {
    if (!user) return;

    const userRef = doc(db, 'users', user.uid);
    const unsubscribe = onSnapshot(
      userRef,
      (docSnap) => {
        if (!docSnap.exists()) return;
        const data = docSnap.data();

        if (data.accentColor) {
          const resolvedAccent = data.accentColor === '#af571b' ? DEFAULT_ACCENT : data.accentColor;
          setAccentColorState(resolvedAccent);
          safeLocalSet('accentColor', resolvedAccent);
        }
        if (Array.isArray(data.colorHistory)) {
          setColorHistory(data.colorHistory);
          safeLocalSet('colorHistory', JSON.stringify(data.colorHistory));
        }
        if (data.customLogo !== undefined) {
          const val = data.customLogo || null;
          setCustomLogoState(val);
          safeLocalSet('customLogo', val);
        }
        if (data.customLogoDark !== undefined) {
          const val = data.customLogoDark || null;
          setCustomLogoDarkState(val);
          safeLocalSet('customLogoDark', val);
        }
        if (data.customLogoHorizontal !== undefined) {
          const val = data.customLogoHorizontal || null;
          setCustomLogoHorizontalState(val);
          safeLocalSet('customLogoHorizontal', val);
        }
        if (data.brandAppName !== undefined) {
          const val = typeof data.brandAppName === 'string' ? data.brandAppName : '';
          setBrandAppNameState(val);
          safeLocalSet('brandAppName', val || null);
        }
        if (typeof data.pdfWatermarkEnabled === 'boolean') {
          setPdfWatermarkEnabledState(data.pdfWatermarkEnabled);
          safeLocalSet('pdfWatermarkEnabled', String(data.pdfWatermarkEnabled));
        }
        if (Array.isArray(data.logoHistory)) {
          const sanitized = data.logoHistory
            .filter((item: any) => item && typeof item.id === 'string' && typeof item.logoUrl === 'string')
            .slice(0, 5);
          setLogoHistoryState(sanitized);
          safeLocalSet('logoHistory', JSON.stringify(sanitized));
        }
        if (data.pwaBrandId !== undefined) {
          const nextId = data.pwaBrandId || null;
          const nextVer = data.pwaBrandVersion || null;
          setPwaBrandIdState(nextId);
          setPwaBrandVersionState(nextVer);
          safeLocalSet('pwaBrandId', nextId);
          safeLocalSet('pwaBrandVersion', nextVer);
          setPwaSyncStatus(nextId ? 'synced' : 'idle');
        } else if (data.customLogo && !safeLocalGet('pwaBrandId')) {
          // One-time auto-migration for existing users who already had a customLogo saved before the HTTPS PWA fix!
          void syncPublicPwaBrandingDoc({
            uid: user.uid,
            logoDataUrl: data.customLogo,
            appName: data.brandAppName || data.clinicName || 'OdontoAdmin',
            themeColor: data.accentColor || DEFAULT_ACCENT,
          }).then((version) => {
            if (version) {
              void setDoc(
                userRef,
                { pwaBrandId: user.uid, pwaBrandVersion: version },
                { merge: true }
              ).catch(() => {});
            }
          });
        }
      },
      (error) => {
        if (!isTransientFirebaseNetworkError(error)) {
          console.error('Error fetching theme settings:', error);
        }
      }
    );

    return () => unsubscribe();
  }, [user]);

  // Apply CSS theme & accent palette variables
  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(resolvedTheme);
    root.style.colorScheme = resolvedTheme;
    root.style.setProperty('--accent', accentColor);

    const hexToRgbLocal = (hex: string) => {
      const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
      return result
        ? {
            r: parseInt(result[1], 16),
            g: parseInt(result[2], 16),
            b: parseInt(result[3], 16),
          }
        : null;
    };

    const getPastel = (hex: string, mix: number) => {
      const rgb = hexToRgbLocal(hex);
      if (!rgb) return hex;
      const r = Math.round(rgb.r * (1 - mix) + 255 * mix);
      const g = Math.round(rgb.g * (1 - mix) + 255 * mix);
      const b = Math.round(rgb.b * (1 - mix) + 255 * mix);
      return '#' + (0x1000000 + (r << 16) + (g << 8) + b).toString(16).slice(1);
    };

    const adjustColor = (hex: string, percent: number) => {
      const num = parseInt(hex.replace('#', ''), 16);
      const amt = Math.round(2.55 * percent);
      const R = (num >> 16) + amt;
      const G = ((num >> 8) & 0x00ff) + amt;
      const B = (num & 0x0000ff) + amt;
      return (
        '#' +
        (
          0x1000000 +
          (R < 255 ? (R < 0 ? 0 : R) : 255) * 0x10000 +
          (G < 255 ? (G < 0 ? 0 : G) : 255) * 0x100 +
          (B < 255 ? (B < 0 ? 0 : B) : 255)
        )
          .toString(16)
          .slice(1)
      );
    };

    const rgb = hexToRgbLocal(accentColor);
    if (rgb) {
      root.style.setProperty('--accent-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`);
    }

    root.style.setProperty('--accent-50', getPastel(accentColor, 0.95));
    root.style.setProperty('--accent-100', getPastel(accentColor, 0.85));
    root.style.setProperty('--accent-200', getPastel(accentColor, 0.7));
    root.style.setProperty('--accent-300', getPastel(accentColor, 0.54));
    root.style.setProperty(
      '--accent-400',
      resolvedTheme === 'dark' ? getPastel(accentColor, 0.44) : getPastel(accentColor, 0.22)
    );
    root.style.setProperty('--accent-500', accentColor);

    if (resolvedTheme === 'dark') {
      root.style.setProperty('--accent-600', accentColor);
      root.style.setProperty('--accent-700', adjustColor(accentColor, -12));
      root.style.setProperty('--accent-800', adjustColor(accentColor, -25));
      root.style.setProperty('--accent-900', adjustColor(accentColor, -35));
    } else {
      root.style.setProperty('--accent-600', adjustColor(accentColor, -10));
      root.style.setProperty('--accent-700', adjustColor(accentColor, -22));
      root.style.setProperty('--accent-800', adjustColor(accentColor, -38));
      root.style.setProperty('--accent-900', adjustColor(accentColor, -52));
    }

    root.style.setProperty(
      '--accent-hover',
      resolvedTheme === 'dark' ? adjustColor(accentColor, -12) : adjustColor(accentColor, -10)
    );
    root.style.setProperty('--accent-light', getPastel(accentColor, 0.6));
    root.style.setProperty('--accent-dark', adjustColor(accentColor, -30));
    root.style.setProperty(
      '--accent-soft',
      resolvedTheme === 'dark'
        ? `rgba(${rgb?.r}, ${rgb?.g}, ${rgb?.b}, 0.15)`
        : `rgba(${rgb?.r}, ${rgb?.g}, ${rgb?.b}, 0.08)`
    );
    root.style.setProperty('--accent-glow', `rgba(${rgb?.r}, ${rgb?.g}, ${rgb?.b}, 0.04)`);

    const themeColorMeta = document.querySelector("meta[name='theme-color']") as HTMLMetaElement | null;
    if (themeColorMeta) {
      themeColorMeta.content = resolvedTheme === 'dark' ? '#121110' : '#f6f4f0';
    }

    safeLocalSet('accentColor', accentColor);
  }, [resolvedTheme, accentColor]);

  // Keep <link rel="manifest">, <link rel="apple-touch-icon">, favicon, and document title pointed to REAL HTTPS URLs!
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const cleanTitle = brandAppName.trim() || 'OdontoAdmin';
    document.title = cleanTitle;

    const appleTitleMeta = document.querySelector(
      "meta[name='apple-mobile-web-app-title']"
    ) as HTMLMetaElement | null;
    if (appleTitleMeta) {
      appleTitleMeta.content = formatPwaShortName(cleanTitle, 'OdontoAdmin');
    }

    const activeBrandId = customLogo ? pwaBrandId : null;
    const manifestHref = buildPwaManifestUrl(activeBrandId, pwaBrandVersion);
    const appleIconHref = buildPwaIconUrl(activeBrandId, 'apple', pwaBrandVersion);
    const faviconHref = activeBrandId
      ? buildPwaIconUrl(activeBrandId, '192', pwaBrandVersion)
      : customLogo || '/icon-192.png';

    const iconLink = document.querySelector("link[rel='icon']") as HTMLLinkElement | null;
    if (iconLink) {
      iconLink.href = faviconHref;
      iconLink.type = activeBrandId || !customLogo ? 'image/png' : 'image/webp';
    }

    const appleLink = document.querySelector("link[rel='apple-touch-icon']") as HTMLLinkElement | null;
    if (appleLink) {
      appleLink.href = appleIconHref;
    }

    // Ensure a single authoritative HTTPS manifest link (#app-manifest) — NEVER blob: or data: URIs!
    document.querySelectorAll("link[rel='manifest']:not(#app-manifest)").forEach((el) => {
      el.parentNode?.removeChild(el);
    });

    let manifestLink = document.getElementById('app-manifest') as HTMLLinkElement | null;
    if (manifestLink) {
      if (manifestLink.getAttribute('href') !== manifestHref) {
        manifestLink.setAttribute('href', manifestHref);
      }
    } else {
      manifestLink = document.createElement('link');
      manifestLink.rel = 'manifest';
      manifestLink.id = 'app-manifest';
      manifestLink.href = manifestHref;
      document.head.appendChild(manifestLink);
    }
  }, [customLogo, pwaBrandId, pwaBrandVersion, brandAppName]);

  const setTheme = (newTheme: Theme) => {
    setThemeState(newTheme);
  };

  const persistUserFields = async (fields: Record<string, any>) => {
    if (!user) return;
    const userRef = doc(db, 'users', user.uid);
    const writePromise = setDoc(userRef, fields, { merge: true });

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      writePromise.catch((e) => console.warn('Deferred brand sync failed:', e));
      return;
    }

    const timeoutSentinel = Symbol('timeout');
    const result = await Promise.race([
      writePromise,
      new Promise<typeof timeoutSentinel>((resolve) =>
        setTimeout(() => resolve(timeoutSentinel), 6000)
      ),
    ]);
    if (result === timeoutSentinel) {
      console.warn('Firestore brand sync timed out; keeping local brand while queued.');
      writePromise.catch((e) => console.warn('Background brand sync failed:', e));
    }
  };

  const setAccentColor = async (color: string) => {
    const normalizedColor = color.toLowerCase();
    setAccentColorState(normalizedColor);

    const nextHistory = [normalizedColor, ...colorHistory.filter((c) => c !== normalizedColor)].slice(
      0,
      6
    );
    setColorHistory(nextHistory);
    safeLocalSet('colorHistory', JSON.stringify(nextHistory));

    if (user) {
      try {
        const userRef = doc(db, 'users', user.uid);
        await updateDoc(userRef, {
          accentColor: normalizedColor,
          colorHistory: nextHistory,
        }).catch(() =>
          setDoc(userRef, { accentColor: normalizedColor, colorHistory: nextHistory }, { merge: true })
        );

        // Keep public PWA manifest theme_color synced when custom branding is active
        if (customLogo && pwaBrandId === user.uid) {
          const newVersion = String(Date.now());
          await updateDoc(doc(db, 'pwa_branding', user.uid), {
            themeColor: normalizedColor,
            version: newVersion,
            updatedAt: new Date().toISOString(),
          })
            .then(() => {
              setPwaBrandVersionState(newVersion);
              safeLocalSet('pwaBrandVersion', newVersion);
              void setDoc(userRef, { pwaBrandVersion: newVersion }, { merge: true }).catch(() => {});
            })
            .catch(() => {});
        }
      } catch (e) {
        console.error('Error saving accent color:', e);
      }
    }
  };

  const setCustomLogo = async (logo: string | null, options?: SaveLogoOptions) => {
    const previousLogo = customLogo;
    const previousHistory = logoHistory;

    setCustomLogoState(logo);
    safeLocalSet('customLogo', logo);

    let nextHistory = logoHistory;
    if (logo) {
      const entry: LogoHistoryEntry = {
        id: `logo_${Date.now()}`,
        label: options?.label || `Versão ${new Date().toLocaleDateString('pt-BR')}`,
        logoUrl: logo,
        darkLogoUrl: customLogoDark,
        horizontalLogoUrl: customLogoHorizontal,
        accentColor,
        savedAt: new Date().toISOString(),
      };
      nextHistory = pushLogoHistoryEntry(logoHistory, entry);
      setLogoHistoryState(nextHistory);
      safeLocalSet('logoHistory', JSON.stringify(nextHistory));
    } else {
      setPwaBrandIdState(null);
      setPwaBrandVersionState(null);
      safeLocalSet('pwaBrandId', null);
      safeLocalSet('pwaBrandVersion', null);
      setPwaSyncStatus('idle');
    }

    if (user) {
      try {
        let nextBrandId: string | null = null;
        let nextBrandVersion: string | null = null;

        if (logo) {
          const syncedVer = await syncPublicPwaBrandingDoc({
            uid: user.uid,
            logoDataUrl: logo,
            appName: brandAppName || 'OdontoAdmin',
            themeColor: accentColor,
            bundle: options?.pwaBundle || null,
            maskableBgHex: options?.maskableBgHex,
          });
          if (syncedVer) {
            nextBrandId = user.uid;
            nextBrandVersion = syncedVer;
          }
        } else {
          await deleteDoc(doc(db, 'pwa_branding', user.uid)).catch(() => {});
        }

        await persistUserFields({
          customLogo: logo,
          logoHistory: nextHistory,
          pwaBrandId: nextBrandId,
          pwaBrandVersion: nextBrandVersion,
        });
      } catch (e) {
        setCustomLogoState(previousLogo);
        safeLocalSet('customLogo', previousLogo);
        setLogoHistoryState(previousHistory);
        safeLocalSet('logoHistory', JSON.stringify(previousHistory));
        console.error('Error saving custom logo:', e);
        throw e;
      }
    } else {
      setPwaSyncStatus(logo ? 'local-only' : 'idle');
    }
  };

  const setCustomLogoDark = async (logo: string | null) => {
    const prev = customLogoDark;
    setCustomLogoDarkState(logo);
    safeLocalSet('customLogoDark', logo);
    try {
      await persistUserFields({ customLogoDark: logo });
    } catch (e) {
      setCustomLogoDarkState(prev);
      safeLocalSet('customLogoDark', prev);
      throw e;
    }
  };

  const setCustomLogoHorizontal = async (logo: string | null) => {
    const prev = customLogoHorizontal;
    setCustomLogoHorizontalState(logo);
    safeLocalSet('customLogoHorizontal', logo);
    try {
      await persistUserFields({ customLogoHorizontal: logo });
    } catch (e) {
      setCustomLogoHorizontalState(prev);
      safeLocalSet('customLogoHorizontal', prev);
      throw e;
    }
  };

  const setBrandAppName = async (name: string) => {
    const cleaned = name.replace(/\s+/g, ' ').trim().slice(0, 60);
    setBrandAppNameState(cleaned);
    safeLocalSet('brandAppName', cleaned || null);

    if (user) {
      try {
        let nextVersion = pwaBrandVersion;
        if (customLogo && pwaBrandId === user.uid) {
          const updatedVer = String(Date.now());
          const effectiveName = cleaned || 'OdontoAdmin';
          await updateDoc(doc(db, 'pwa_branding', user.uid), {
            appName: effectiveName,
            shortName: formatPwaShortName(effectiveName, 'OdontoAdmin'),
            version: updatedVer,
            updatedAt: new Date().toISOString(),
          })
            .then(() => {
              nextVersion = updatedVer;
              setPwaBrandVersionState(updatedVer);
              safeLocalSet('pwaBrandVersion', updatedVer);
            })
            .catch(() => {});
        }
        await persistUserFields({
          brandAppName: cleaned || null,
          ...(nextVersion ? { pwaBrandVersion: nextVersion } : {}),
        });
      } catch (e) {
        console.error('Error saving brand app name:', e);
        throw e;
      }
    }
  };

  const setPdfWatermarkEnabled = async (enabled: boolean) => {
    setPdfWatermarkEnabledState(enabled);
    safeLocalSet('pdfWatermarkEnabled', String(enabled));
    try {
      await persistUserFields({ pdfWatermarkEnabled: enabled });
    } catch (e) {
      console.error('Error saving PDF watermark setting:', e);
    }
  };

  const restoreLogoFromHistory = async (entry: LogoHistoryEntry) => {
    if (entry.darkLogoUrl !== undefined) {
      setCustomLogoDarkState(entry.darkLogoUrl || null);
      safeLocalSet('customLogoDark', entry.darkLogoUrl || null);
    }
    if (entry.horizontalLogoUrl !== undefined) {
      setCustomLogoHorizontalState(entry.horizontalLogoUrl || null);
      safeLocalSet('customLogoHorizontal', entry.horizontalLogoUrl || null);
    }
    await setCustomLogo(entry.logoUrl, { label: entry.label });
    if (user && (entry.darkLogoUrl !== undefined || entry.horizontalLogoUrl !== undefined)) {
      await persistUserFields({
        customLogoDark: entry.darkLogoUrl ?? customLogoDark,
        customLogoHorizontal: entry.horizontalLogoUrl ?? customLogoHorizontal,
      }).catch(() => {});
    }
  };

  const deleteLogoHistoryEntry = async (id: string) => {
    const next = logoHistory.filter((item) => item.id !== id);
    setLogoHistoryState(next);
    safeLocalSet('logoHistory', JSON.stringify(next));
    await persistUserFields({ logoHistory: next }).catch(() => {});
  };

  const resetToDefaults = async () => {
    setAccentColorState(DEFAULT_ACCENT);
    setCustomLogoState(null);
    setCustomLogoDarkState(null);
    setCustomLogoHorizontalState(null);
    setBrandAppNameState('');
    setPdfWatermarkEnabledState(false);
    setPwaBrandIdState(null);
    setPwaBrandVersionState(null);
    setPwaSyncStatus('idle');

    safeLocalSet('accentColor', DEFAULT_ACCENT);
    safeLocalSet('customLogo', null);
    safeLocalSet('customLogoDark', null);
    safeLocalSet('customLogoHorizontal', null);
    safeLocalSet('brandAppName', null);
    safeLocalSet('pdfWatermarkEnabled', null);
    safeLocalSet('pwaBrandId', null);
    safeLocalSet('pwaBrandVersion', null);

    if (user) {
      try {
        await deleteDoc(doc(db, 'pwa_branding', user.uid)).catch(() => {});
        const userRef = doc(db, 'users', user.uid);
        await setDoc(
          userRef,
          {
            accentColor: DEFAULT_ACCENT,
            customLogo: null,
            customLogoDark: null,
            customLogoHorizontal: null,
            brandAppName: null,
            pdfWatermarkEnabled: false,
            pwaBrandId: null,
            pwaBrandVersion: null,
          },
          { merge: true }
        );
      } catch (e) {
        console.error('Error resetting defaults:', e);
      }
    }
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        resolvedTheme,
        accentColor,
        setAccentColor,
        colorHistory,
        customLogo,
        customLogoDark,
        customLogoHorizontal,
        brandAppName,
        pdfWatermarkEnabled,
        logoHistory,
        pwaBrandId,
        pwaBrandVersion,
        pwaSyncStatus,
        setCustomLogo,
        setCustomLogoDark,
        setCustomLogoHorizontal,
        setBrandAppName,
        setPdfWatermarkEnabled,
        restoreLogoFromHistory,
        deleteLogoHistoryEntry,
        resetToDefaults,
      }}
    >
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
