import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { LayoutGrid, X } from 'lucide-react';
import { motion, LayoutGroup } from 'motion/react';
import {
  ConfigurableNavId,
  MOBILE_NAV_ITEMS,
  isNavRouteActive,
} from '../config/navigation';
import { useMobileDockSlots } from '../hooks/useMobileDockSlots';
import { MobileNavSheet } from './MobileNavSheet';
import { showToast } from '../context/ToastContext';

interface MobileBottomNavProps {
  user: {
    displayName?: string | null;
    email?: string | null;
    photoURL?: string | null;
  } | null;
  theme: 'light' | 'dark' | 'system';
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
  onLogout: () => void;
  deferredPrompt: unknown;
  onInstallPWA: () => void;
  onToggleCalculator: () => void;
  isCalculatorMinimized: boolean;
  onOpenSearch: () => void;
  onScrollToTop: () => void;
}

interface DragState {
  itemId: ConfigurableNavId;
  source: 'dock' | 'sheet';
  sourceSlotIndex?: 0 | 1 | 2;
  x: number;
  y: number;
  hoveredSlotIndex: 0 | 1 | 2 | null;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  user,
  theme,
  setTheme,
  onLogout,
  deferredPrompt,
  onInstallPWA,
  onToggleCalculator,
  isCalculatorMinimized,
  onOpenSearch,
  onScrollToTop,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { slots, placeInSlot, resetSlots, isDefault } = useMobileDockSlots();

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [selectedForPlacementId, setSelectedForPlacementId] =
    useState<ConfigurableNavId | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  const slotRefs = useRef<(HTMLButtonElement | null)[]>([null, null, null]);
  const suppressNextClickRef = useRef(false);
  const cleanupDragListenersRef = useRef<(() => void) | null>(null);

  const closeSheet = useCallback(() => {
    setIsMenuOpen(false);
    setIsEditMode(false);
    setSelectedForPlacementId(null);
  }, []);

  // Close sheet when route changes
  useEffect(() => {
    closeSheet();
  }, [location.pathname, closeSheet]);

  // Escape closes edit mode / sheet
  useEffect(() => {
    if (!isMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeSheet();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMenuOpen, closeSheet]);

  // VisualViewport keyboard fallback for iOS Safari / Android WebViews
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    let baselineHeight = Math.max(window.innerHeight, vv.height);

    const handleViewportChange = () => {
      if (vv.height > baselineHeight) {
        baselineHeight = vv.height;
      }
      const shrunkBy = baselineHeight - vv.height;
      setIsKeyboardOpen(shrunkBy > 150);
    };

    vv.addEventListener('resize', handleViewportChange);
    return () => vv.removeEventListener('resize', handleViewportChange);
  }, []);

  // Cleanup any active drag listeners on unmount
  useEffect(() => {
    return () => {
      cleanupDragListenersRef.current?.();
    };
  }, []);

  const hitTestDockSlot = useCallback(
    (x: number, y: number): 0 | 1 | 2 | null => {
      for (let i = 0; i < 3; i++) {
        const el = slotRefs.current[i];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (
          x >= rect.left - 4 &&
          x <= rect.right + 4 &&
          y >= rect.top - 32 &&
          y <= rect.bottom + 24
        ) {
          return i as 0 | 1 | 2;
        }
      }
      return null;
    },
    []
  );

  const shouldSuppressClick = useCallback(() => {
    return suppressNextClickRef.current;
  }, []);

  const startPressHold = useCallback(
    (
      e: React.PointerEvent,
      itemId: ConfigurableNavId,
      source: 'dock' | 'sheet',
      sourceSlotIndex?: 0 | 1 | 2
    ) => {
      if (!isEditMode) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      cleanupDragListenersRef.current?.();

      const pointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      let latestX = startX;
      let latestY = startY;
      let dragActivated = false;
      let latestHovered: 0 | 1 | 2 | null =
        source === 'dock' && sourceSlotIndex !== undefined ? sourceSlotIndex : null;

      const holdDelay = 120;

      const preventTouchScroll = (touchEvent: TouchEvent) => {
        if (dragActivated) {
          touchEvent.preventDefault();
        }
      };

      const finishListeners = () => {
        window.clearTimeout(timerId);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        window.removeEventListener('touchmove', preventTouchScroll);
        document.body.style.userSelect = '';
        (document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string }).webkitUserSelect = '';
        cleanupDragListenersRef.current = null;
      };

      const timerId = window.setTimeout(() => {
        dragActivated = true;
        suppressNextClickRef.current = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(15);
          } catch {
            // Ignore vibration restrictions
          }
        }
        document.body.style.userSelect = 'none';
        (document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string }).webkitUserSelect = 'none';
        window.addEventListener('touchmove', preventTouchScroll, { passive: false });

        latestHovered = hitTestDockSlot(latestX, latestY);
        setDragState({
          itemId,
          source,
          sourceSlotIndex,
          x: latestX,
          y: latestY,
          hoveredSlotIndex: latestHovered,
        });
      }, holdDelay);

      const onPointerMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        latestX = moveEvent.clientX;
        latestY = moveEvent.clientY;

        const distance = Math.hypot(latestX - startX, latestY - startY);
        if (!dragActivated) {
          if (distance > 10) {
            finishListeners();
          }
          return;
        }

        const nextHovered = hitTestDockSlot(latestX, latestY);
        latestHovered = nextHovered;

        setDragState({
          itemId,
          source,
          sourceSlotIndex,
          x: latestX,
          y: latestY,
          hoveredSlotIndex: nextHovered,
        });
      };

      const onPointerUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== pointerId) return;
        const wasActivated = dragActivated;
        const finalHovered = hitTestDockSlot(upEvent.clientX, upEvent.clientY);

        finishListeners();

        if (!wasActivated) return;

        setDragState(null);
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 250);

        if (finalHovered !== null) {
          const wasAlreadyInSlot = slots[finalHovered] === itemId;
          placeInSlot(finalHovered, itemId);
          if (!wasAlreadyInSlot && source === 'sheet') {
            showToast(`${MOBILE_NAV_ITEMS[itemId].label} fixado na barra`, 'info');
          }
        }
      };

      const onPointerCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== pointerId) return;
        const wasActivated = dragActivated;
        finishListeners();
        if (wasActivated) {
          setDragState(null);
          window.setTimeout(() => {
            suppressNextClickRef.current = false;
          }, 250);
        }
      };

      window.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
      cleanupDragListenersRef.current = finishListeners;
    },
    [hitTestDockSlot, isEditMode, placeInSlot, slots]
  );

  const handleNavigateRoute = useCallback(
    (to: string, isExactMatch: boolean, isNestedMatch: boolean) => {
      if (isExactMatch) {
        closeSheet();
        onScrollToTop();
        return;
      }
      if (isNestedMatch) {
        closeSheet();
        navigate(to);
        return;
      }
      closeSheet();
      navigate(to);
    },
    [closeSheet, navigate, onScrollToTop]
  );

  const dashboardItem = MOBILE_NAV_ITEMS.dashboard;
  const isDashboardActive = isNavRouteActive(location.pathname, dashboardItem);
  const isAnyDockSlotActive =
    isDashboardActive ||
    slots.some((id) => isNavRouteActive(location.pathname, MOBILE_NAV_ITEMS[id]));
  const isSecondaryRouteActive = !isAnyDockSlotActive;

  const isDragOrEdit = isEditMode || Boolean(dragState);
  const keepDockVisible = isMenuOpen || isDragOrEdit;

  return (
    <>
      <MobileNavSheet
        isOpen={isMenuOpen}
        onClose={closeSheet}
        isEditMode={isEditMode}
        onToggleEditMode={() => {
          setIsEditMode((prev) => !prev);
          setSelectedForPlacementId(null);
        }}
        slots={slots}
        isDefaultSlots={isDefault}
        onResetSlots={resetSlots}
        selectedForPlacementId={selectedForPlacementId}
        onSelectForPlacement={setSelectedForPlacementId}
        activeDragItemId={dragState?.itemId ?? null}
        onStartPressHold={(e, itemId, source) => startPressHold(e, itemId, source)}
        shouldSuppressClick={shouldSuppressClick}
        onNavigateItem={(to) => {
          closeSheet();
          navigate(to);
        }}
        user={user}
        theme={theme}
        setTheme={setTheme}
        onLogout={onLogout}
        deferredPrompt={deferredPrompt}
        onInstallPWA={onInstallPWA}
        onToggleCalculator={onToggleCalculator}
        isCalculatorMinimized={isCalculatorMinimized}
        onOpenSearch={onOpenSearch}
      />

      {/* iPhone / Apple Music Inspired Floating Pill Dock */}
      <nav
        aria-label="Navegação principal"
        data-keep-visible={keepDockVisible ? 'true' : 'false'}
        className={`mobile-floating-dock fixed inset-x-4 bottom-[max(0.75rem,env(safe-area-inset-bottom,0px))] z-[70] md:hidden no-print transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isKeyboardOpen && !keepDockVisible
            ? 'translate-y-[calc(100%+2.5rem)] opacity-0 pointer-events-none'
            : 'translate-y-0 opacity-100'
        }`}
      >
        <LayoutGroup id="mobile-dock-pill">
          <div className="max-w-[400px] mx-auto h-[62px] p-1.5 rounded-full bg-white/75 dark:bg-[#1c1a18]/78 backdrop-blur-2xl backdrop-saturate-150 border border-white/80 dark:border-white/[0.14] ring-1 ring-black/[0.06] dark:ring-white/[0.04] shadow-[0_10px_30px_rgba(28,25,23,0.12),0_2px_6px_rgba(28,25,23,0.06),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_12px_34px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.14)] flex items-center gap-0.5">
            {/* Slot 0: Fixed Início */}
            <button
              type="button"
              onClick={() =>
                handleNavigateRoute(dashboardItem.to, isDashboardActive, false)
              }
              aria-current={isDashboardActive ? 'page' : undefined}
              className={`h-[50px] flex-1 min-w-0 rounded-full flex flex-col items-center justify-center gap-0.5 relative select-none touch-manipulation transition-[color,background-color,border-color,opacity,transform] active:scale-[0.95] cursor-pointer ${
                isDashboardActive && !isMenuOpen
                  ? 'text-accent font-medium'
                  : 'text-text-primary/75 hover:text-text-primary dark:text-[#f2ede6]/80 dark:hover:text-[#f2ede6] font-medium'
              } ${isDragOrEdit ? 'opacity-45' : ''}`}
            >
              {isDashboardActive && !isMenuOpen && !isDragOrEdit && (
                <motion.span
                  layoutId="mobile-dock-active-pill"
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 rounded-full bg-black/[0.055] dark:bg-white/[0.11]"
                />
              )}
              <dashboardItem.icon
                className="w-[21px] h-[21px] shrink-0 relative z-10"
                strokeWidth={isDashboardActive && !isMenuOpen ? 2 : 1.75}
                fill={isDashboardActive && !isMenuOpen ? 'currentColor' : 'none'}
                fillOpacity={isDashboardActive && !isMenuOpen ? 0.14 : 0}
              />
              <span className="text-[10.5px] leading-none tracking-[-0.005em] truncate max-w-full px-1 relative z-10">
                {dashboardItem.mobileLabel}
              </span>
            </button>

            {/* Slots 1, 2, 3: Configurable Slots */}
            {slots.map((slotItemId, idx) => {
              const slotIndex = idx as 0 | 1 | 2;
              const item = MOBILE_NAV_ITEMS[slotItemId];
              const isExactMatch = location.pathname === item.to;
              const isActive = isNavRouteActive(location.pathname, item);
              const isHovered = dragState?.hoveredSlotIndex === slotIndex;
              const isDragSource =
                dragState?.source === 'dock' &&
                dragState.sourceSlotIndex === slotIndex;
              const isReadyToReceive =
                isEditMode && Boolean(selectedForPlacementId);
              const showSlotActive = isActive && !isMenuOpen && !isDragOrEdit;

              return (
                <button
                  key={`${slotIndex}-${slotItemId}`}
                  ref={(el) => {
                    slotRefs.current[slotIndex] = el;
                  }}
                  type="button"
                  onPointerDown={
                    isEditMode
                      ? (e) => startPressHold(e, slotItemId, 'dock', slotIndex)
                      : undefined
                  }
                  onContextMenu={
                    isEditMode ? (e) => e.preventDefault() : undefined
                  }
                  onClick={(e) => {
                    if (suppressNextClickRef.current) {
                      e.preventDefault();
                      return;
                    }
                    if (isEditMode && selectedForPlacementId) {
                      placeInSlot(slotIndex, selectedForPlacementId);
                      showToast(
                        `${MOBILE_NAV_ITEMS[selectedForPlacementId].label} fixado na barra`,
                        'info'
                      );
                      setSelectedForPlacementId(null);
                      return;
                    }
                    if (isEditMode) {
                      return;
                    }
                    handleNavigateRoute(item.to, isExactMatch, isActive);
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={
                    isEditMode
                      ? `Espaço ${slotIndex + 1}: ${item.label}`
                      : item.label
                  }
                  className={`h-[50px] flex-1 min-w-0 rounded-full flex flex-col items-center justify-center gap-0.5 relative select-none ${
                    isEditMode ? 'touch-none' : 'touch-manipulation'
                  } transition-[color,background-color,border-color,opacity,transform] active:scale-[0.95] cursor-pointer ${
                    isHovered
                      ? 'border border-dashed border-accent bg-accent/15 text-accent scale-[1.03]'
                      : isReadyToReceive
                        ? 'border border-dashed border-accent/60 bg-accent/[0.06] text-text-primary'
                        : isEditMode
                          ? 'border border-dashed border-border-subtle bg-black/[0.04] dark:bg-white/[0.06] text-text-primary'
                          : showSlotActive
                            ? 'text-accent font-medium'
                            : 'text-text-primary/75 hover:text-text-primary dark:text-[#f2ede6]/80 dark:hover:text-[#f2ede6] font-medium'
                  } ${isDragSource ? 'opacity-35' : ''}`}
                >
                  {showSlotActive && (
                    <motion.span
                      layoutId="mobile-dock-active-pill"
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute inset-0 rounded-full bg-black/[0.055] dark:bg-white/[0.11]"
                    />
                  )}
                  <item.icon
                    className="w-[21px] h-[21px] shrink-0 relative z-10"
                    strokeWidth={showSlotActive ? 2 : 1.75}
                    fill={showSlotActive ? 'currentColor' : 'none'}
                    fillOpacity={showSlotActive ? 0.14 : 0}
                  />
                  <span className="text-[10.5px] leading-none tracking-[-0.005em] truncate max-w-full px-1 relative z-10">
                    {item.mobileLabel}
                  </span>
                </button>
              );
            })}

            {/* Slot 4: Fixed Menu Toggle */}
            <button
              type="button"
              onClick={() => {
                if (isMenuOpen) {
                  closeSheet();
                } else {
                  setIsMenuOpen(true);
                }
              }}
              aria-expanded={isMenuOpen}
              aria-controls="mobile-nav-sheet"
              aria-label={isMenuOpen ? 'Fechar menu' : 'Abrir menu'}
              className={`h-[50px] flex-1 min-w-0 rounded-full flex flex-col items-center justify-center gap-0.5 relative select-none touch-manipulation transition-[color,background-color,border-color,opacity,transform] active:scale-[0.95] cursor-pointer ${
                isMenuOpen || isSecondaryRouteActive
                  ? 'text-accent font-medium'
                  : 'text-text-primary/75 hover:text-text-primary dark:text-[#f2ede6]/80 dark:hover:text-[#f2ede6] font-medium'
              } ${dragState ? 'opacity-45' : ''}`}
            >
              {(isMenuOpen || isSecondaryRouteActive) && !isDragOrEdit && (
                <motion.span
                  layoutId="mobile-dock-active-pill"
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 rounded-full bg-black/[0.055] dark:bg-white/[0.11]"
                />
              )}
              {isMenuOpen ? (
                <X
                  className="w-[21px] h-[21px] shrink-0 relative z-10"
                  strokeWidth={2}
                />
              ) : (
                <LayoutGrid
                  className="w-[21px] h-[21px] shrink-0 relative z-10"
                  strokeWidth={isSecondaryRouteActive ? 2 : 1.75}
                  fill={isSecondaryRouteActive ? 'currentColor' : 'none'}
                  fillOpacity={isSecondaryRouteActive ? 0.14 : 0}
                />
              )}
              <span className="text-[10.5px] leading-none tracking-[-0.005em] truncate max-w-full px-1 relative z-10">
                Menu
              </span>
            </button>
          </div>
        </LayoutGroup>
      </nav>

      {/* Floating Drag Ghost Portal */}
      {dragState &&
        typeof document !== 'undefined' &&
        createPortal(
          (() => {
            const dragItem = MOBILE_NAV_ITEMS[dragState.itemId];
            return (
              <div
                style={{
                  transform: `translate3d(${dragState.x}px, ${dragState.y - 54}px, 0) translate(-50%, -50%)`,
                }}
                className="fixed top-0 left-0 z-[120] pointer-events-none select-none bg-white/88 dark:bg-[#1f1d1b]/90 backdrop-blur-xl border border-accent/60 rounded-2xl px-3.5 py-2 shadow-[0_12px_28px_rgba(28,25,23,0.18)] dark:shadow-[0_12px_28px_rgba(0,0,0,0.6)] flex flex-col items-center gap-1"
              >
                <dragItem.icon
                  className="w-5 h-5 text-accent"
                  strokeWidth={1.5}
                />
                <span className="text-[11px] font-medium text-text-primary leading-none">
                  {dragItem.mobileLabel}
                </span>
              </div>
            );
          })(),
          document.body
        )}
    </>
  );
};
