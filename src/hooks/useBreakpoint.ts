import { useState, useEffect } from 'react';

export interface BreakpointState {
  isMobile: boolean;       // < 768px
  isTablet: boolean;       // >= 768px and < 1024px
  isDesktop: boolean;      // >= 1024px
  isWideDesktop: boolean;  // >= 1440px
  width: number;
  height: number;
}

export function useBreakpoint(): BreakpointState {
  const [state, setState] = useState<BreakpointState>(() => {
    if (typeof window === 'undefined') {
      return {
        isMobile: false,
        isTablet: false,
        isDesktop: true,
        isWideDesktop: false,
        width: 1200,
        height: 800
      };
    }
    const width = window.innerWidth;
    const height = window.innerHeight;
    return {
      isMobile: width < 768,
      isTablet: width >= 768 && width < 1024,
      isDesktop: width >= 1024,
      isWideDesktop: width >= 1440,
      width,
      height
    };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let timeoutId: any = null;
    const handleResize = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        const width = window.innerWidth;
        const height = window.innerHeight;
        setState({
          isMobile: width < 768,
          isTablet: width >= 768 && width < 1024,
          isDesktop: width >= 1024,
          isWideDesktop: width >= 1440,
          width,
          height
        });
      }, 50);
    };

    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('orientationchange', handleResize, { passive: true });

    return () => {
      clearTimeout(timeoutId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  return state;
}
