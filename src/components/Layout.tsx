import React from 'react';
import { NavLink, useNavigate, useLocation, useOutlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Logo } from './Logo';
import { GlobalSearchTrigger, GlobalSearchModal } from './GlobalSearch';
import { ErrorBoundary } from './ErrorBoundary';
import { SyncIndicator } from './SyncIndicator';
import {
  LayoutDashboard,
  Users,
  Calendar,
  DollarSign,
  BrainCircuit,
  LogOut,
  Sun,
  Moon,
  Menu,
  X,
  Download,
  Trash2,
  Settings,
  Package,
  Microscope,
  Briefcase,
  Megaphone,
  Calculator,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { motion, AnimatePresence, LayoutGroup } from 'motion/react';
import { CalculatorPopup } from './CalculatorPopup';

const SidebarContent = ({
  user,
  theme,
  setTheme,
  handleLogout,
  setIsMobileMenuOpen,
  navItems,
  deferredPrompt,
  handleInstallPWA,
  isCollapsed,
  toggleCalculator,
  isCalculatorMinimized,
  calculatorButtonRef,
  setIsSearchOpen,
  navGroupId,
}: any) => {
  const [showSettings, setShowSettings] = React.useState(false);

  return (
    <aside
      className={`flex flex-col h-full bg-surface border-r border-border-subtle overflow-hidden transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isCollapsed ? 'w-16' : 'w-64'
      }`}
    >
      <div
        className={`h-16 px-4 flex items-center justify-between gap-2 border-b border-border-subtle shrink-0 ${
          isCollapsed ? 'justify-center px-2' : ''
        }`}
      >
        <div className={isCollapsed ? '' : 'flex-1 min-w-0'}>
          {!isCollapsed ? <Logo /> : <Logo iconOnly />}
        </div>

        <button
          type="button"
          onClick={() => setIsMobileMenuOpen(false)}
          className="md:hidden p-1.5 text-text-secondary hover:text-text-primary hover:bg-surface-raised rounded-lg shrink-0 transition-colors"
          aria-label="Fechar menu"
        >
          <X className="w-[18px] h-[18px]" strokeWidth={1.5} />
        </button>
      </div>

      {/* Sidebar Search */}
      <div className="px-3 pt-3 pb-2 hidden md:block">
        <GlobalSearchTrigger
          variant="sidebar"
          isCollapsed={isCollapsed}
          onClick={() => setIsSearchOpen(true)}
        />
      </div>

      <LayoutGroup id={navGroupId}>
        {/* Primary AI Assistant entry */}
        <div className="px-3 pt-1 pb-2">
          <NavLink
            to="/ai-assistant"
            onClick={() => setIsMobileMenuOpen(false)}
            className={({ isActive }) =>
              `relative flex items-center h-9 rounded-lg text-sm transition-colors ${
                isActive
                  ? 'bg-accent/10 dark:bg-accent/15 text-accent font-medium'
                  : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised/70 font-normal'
              } ${isCollapsed ? 'w-9 justify-center mx-auto' : 'px-3 w-full gap-2.5'}`
            }
            title="Assistente IA"
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span
                    layoutId="sidebar-active-indicator"
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-accent"
                  />
                )}
                <span className="w-5 h-5 flex items-center justify-center shrink-0">
                  <BrainCircuit
                    className={`w-[18px] h-[18px] ${
                      isActive ? 'text-accent' : 'text-accent/80'
                    }`}
                    strokeWidth={1.5}
                  />
                </span>
                {!isCollapsed && <span className="truncate">Assistente IA</span>}
              </>
            )}
          </NavLink>
        </div>

        {!isCollapsed && (
          <div className="px-6 pt-3 pb-1.5">
            <span className="text-xs font-medium text-text-muted">Clínica e gestão</span>
          </div>
        )}

        <nav className="flex-1 px-3 space-y-1 overflow-y-auto hide-scrollbar pb-3">
          {navItems.map((item: any) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setIsMobileMenuOpen(false)}
              className={({ isActive }) =>
                `relative flex items-center h-9 rounded-lg text-sm transition-colors ${
                  isActive
                    ? 'bg-accent/10 dark:bg-accent/15 text-accent font-medium'
                    : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised/70 font-normal'
                } ${isCollapsed ? 'w-9 justify-center mx-auto' : 'px-3 w-full gap-2.5'}`
              }
              title={isCollapsed ? item.label : undefined}
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="sidebar-active-indicator"
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-accent"
                    />
                  )}
                  <span className="w-5 h-5 flex items-center justify-center shrink-0">
                    <item.icon
                      className={`w-[18px] h-[18px] ${
                        isActive ? 'text-accent' : 'text-text-muted'
                      }`}
                      strokeWidth={1.5}
                    />
                  </span>
                  {!isCollapsed && <span className="truncate">{item.label}</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </LayoutGroup>

      <div className="p-3 border-t border-border-subtle space-y-2.5 shrink-0">
        {/* Row 1: Theme & Utils */}
        <div className={`flex items-center gap-1.5 ${isCollapsed ? 'flex-col' : 'flex-row'}`}>
          <div
            className={`bg-surface-raised p-0.5 rounded-lg border border-border-subtle relative flex ${
              isCollapsed ? 'flex-col w-9' : 'flex-1 flex-row'
            }`}
          >
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`flex-1 h-7 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                theme === 'light'
                  ? 'bg-surface text-accent shadow-xs'
                  : 'text-text-muted hover:text-text-primary'
              }`}
              title="Modo claro"
              aria-label="Ativar modo claro"
            >
              <Sun className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`flex-1 h-7 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                theme === 'dark'
                  ? 'bg-surface text-accent shadow-xs'
                  : 'text-text-muted hover:text-text-primary'
              }`}
              title="Modo escuro"
              aria-label="Ativar modo escuro"
            >
              <Moon className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>

          <button
            ref={calculatorButtonRef}
            type="button"
            onClick={toggleCalculator}
            className={`h-8 w-8 flex items-center justify-center rounded-lg border transition-colors shrink-0 cursor-pointer ${
              isCalculatorMinimized
                ? 'bg-accent/10 border-accent/40 text-accent'
                : 'bg-surface-raised border-border-subtle text-text-secondary hover:text-text-primary'
            }`}
            title="Calculadora"
            aria-label="Abrir calculadora"
          >
            <Calculator className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <NavLink
            to="/trash"
            onClick={() => setIsMobileMenuOpen(false)}
            className={({ isActive }) =>
              `h-8 w-8 flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
                isActive
                  ? 'bg-accent/10 border-accent/40 text-accent'
                  : 'bg-surface-raised border-border-subtle text-text-secondary hover:text-text-primary'
              }`
            }
            title="Lixeira"
            aria-label="Lixeira"
          >
            <Trash2 className="w-4 h-4" strokeWidth={1.5} />
          </NavLink>
        </div>

        {/* Row 2: Account & Settings */}
        <div className={`flex items-center gap-1.5 ${isCollapsed ? 'flex-col' : 'flex-row'}`}>
          <NavLink
            to="/profile"
            onClick={() => setIsMobileMenuOpen(false)}
            className={({ isActive }) =>
              `h-9 w-9 flex items-center justify-center rounded-lg transition-colors shrink-0 ${
                isActive
                  ? 'bg-accent/10 text-accent'
                  : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised'
              }`
            }
            title="Configurações"
            aria-label="Configurações"
          >
            <Settings className="w-[18px] h-[18px]" strokeWidth={1.5} />
          </NavLink>

          <div
            onClick={() => setShowSettings(!showSettings)}
            className={`flex items-center gap-2.5 h-9 rounded-lg hover:bg-surface-raised relative cursor-pointer transition-colors ${
              isCollapsed ? 'w-9 justify-center' : 'flex-1 px-2 min-w-0'
            }`}
            aria-label="Menu do usuário"
            aria-expanded={showSettings}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setShowSettings(!showSettings);
              }
            }}
          >
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt=""
                className="w-7 h-7 rounded-full border border-border-subtle shrink-0 object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="w-7 h-7 rounded-full bg-accent/12 border border-accent/20 text-xs font-medium text-accent flex items-center justify-center shrink-0">
                {(user?.displayName || user?.email || 'D').charAt(0).toUpperCase()}
              </span>
            )}
            {!isCollapsed && (
              <span className="text-xs font-medium text-text-primary truncate flex-1 text-left select-none">
                {user?.displayName || user?.email}
              </span>
            )}

            <AnimatePresence>
              {showSettings && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className={`absolute bottom-full mb-2 bg-surface border border-border-subtle rounded-xl shadow-lg overflow-hidden z-50 p-1 min-w-[160px] ${
                    isCollapsed ? 'left-full ml-3 bottom-0' : 'left-0 right-0'
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleLogout();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors text-xs font-medium cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" strokeWidth={1.5} />
                    Sair da conta
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {deferredPrompt && (
            <button
              type="button"
              onClick={handleInstallPWA}
              className="h-9 w-9 rounded-lg bg-accent/10 text-accent hover:bg-accent/15 transition-colors border border-accent/20 flex items-center justify-center shrink-0 cursor-pointer"
              title="Instalar aplicativo"
              aria-label="Instalar aplicativo"
            >
              <Download className="w-4 h-4" strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};

export const Layout: React.FC = () => {
  const { user, logOut, firestoreError } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const outlet = useOutlet();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = React.useState(false);
  const [isCollapsed, setIsCollapsed] = React.useState(false);
  const [isCalculatorOpen, setIsCalculatorOpen] = React.useState(false);
  const [isCalculatorMinimized, setIsCalculatorMinimized] = React.useState(false);
  const calculatorButtonRef = React.useRef<HTMLButtonElement>(null);
  const [isSearchOpen, setIsSearchOpen] = React.useState(false);
  const [deferredPrompt, setDeferredPrompt] = React.useState<any>(null);
  const isFullBleedPage = location.pathname.startsWith('/ai-assistant');

  React.useEffect(() => {
    const handleBeforeInstallPrompt = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  const handleInstallPWA = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  const navItems = [
    { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
    { to: '/dentists', icon: Briefcase, label: 'Dentistas' },
    { to: '/patients', icon: Users, label: 'Pacientes' },
    { to: '/agenda', icon: Calendar, label: 'Agenda' },
    { to: '/financial', icon: DollarSign, label: 'Financeiro' },
    { to: '/pricing', icon: Calculator, label: 'Precificação' },
    { to: '/marketing', icon: Megaphone, label: 'Marketing' },
    { to: '/inventory', icon: Package, label: 'Estoque' },
    { to: '/laboratory', icon: Microscope, label: 'Laboratório' },
  ];

  const handleToggleCalculator = () => {
    if (!isCalculatorOpen) {
      setIsCalculatorOpen(true);
      setIsCalculatorMinimized(false);
    } else {
      setIsCalculatorMinimized((prev) => !prev);
    }
  };

  const handleLogout = async () => {
    await logOut();
    navigate('/');
  };

  return (
    <div className="flex h-[100dvh] bg-bg overflow-hidden font-sans">
      {/* Desktop Sidebar */}
      <div className="hidden md:flex h-full shrink-0 relative no-print">
        <SidebarContent
          user={user}
          theme={theme}
          setTheme={setTheme}
          handleLogout={handleLogout}
          setIsMobileMenuOpen={setIsMobileMenuOpen}
          navItems={navItems}
          deferredPrompt={deferredPrompt}
          handleInstallPWA={handleInstallPWA}
          isCollapsed={isCollapsed}
          toggleCalculator={handleToggleCalculator}
          isCalculatorMinimized={isCalculatorMinimized}
          calculatorButtonRef={calculatorButtonRef}
          setIsSearchOpen={setIsSearchOpen}
          navGroupId="desktop-nav"
        />

        <button
          type="button"
          onClick={() => setIsCollapsed(!isCollapsed)}
          disabled={isSearchOpen}
          className={`absolute right-0 translate-x-1/2 top-5 z-50 w-6 h-8 rounded-lg bg-surface border border-border-subtle shadow-xs flex items-center justify-center text-text-secondary hover:text-text-primary transition-colors ${
            isSearchOpen ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
          }`}
          title={isCollapsed ? 'Expandir menu' : 'Recolher menu'}
          aria-label={isCollapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
        >
          {isCollapsed ? (
            <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          ) : (
            <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
          )}
        </button>
      </div>

      <div className="flex-1 flex flex-col min-w-0 h-full relative">
        {/* Mobile Header */}
        <header className="md:hidden h-16 bg-surface border-b border-border-subtle z-40 flex items-center justify-between px-4 shrink-0">
          <Logo />
          <div className="flex items-center gap-2">
            <SyncIndicator variant="header" />
            <GlobalSearchTrigger variant="header" onClick={() => setIsSearchOpen(true)} />
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="p-2 text-text-secondary hover:text-text-primary hover:bg-surface-raised rounded-lg transition-colors"
              aria-label={isMobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
              aria-expanded={isMobileMenuOpen}
            >
              {isMobileMenuOpen ? (
                <X className="w-5 h-5" strokeWidth={1.5} />
              ) : (
                <Menu className="w-5 h-5" strokeWidth={1.5} />
              )}
            </button>
          </div>
        </header>

        <AnimatePresence>
          {isMobileMenuOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setIsMobileMenuOpen(false)}
                className="fixed inset-0 bg-black/30 dark:bg-black/55 backdrop-blur-xs z-[60] md:hidden"
              />
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="fixed top-0 bottom-0 left-0 z-[70] md:hidden w-64"
              >
                <div className="h-full">
                  <SidebarContent
                    user={user}
                    theme={theme}
                    setTheme={setTheme}
                    handleLogout={handleLogout}
                    setIsMobileMenuOpen={setIsMobileMenuOpen}
                    navItems={navItems}
                    deferredPrompt={deferredPrompt}
                    handleInstallPWA={handleInstallPWA}
                    toggleCalculator={() => {
                      handleToggleCalculator();
                      setIsMobileMenuOpen(false);
                    }}
                    isCalculatorMinimized={isCalculatorMinimized}
                    setIsSearchOpen={setIsSearchOpen}
                    navGroupId="mobile-nav"
                  />
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>

        {/* Main Content */}
        <GlobalSearchModal
          isOpen={isSearchOpen}
          onClose={() => setIsSearchOpen(false)}
          onToggle={() => setIsSearchOpen((prev) => !prev)}
          onOpenCalculator={() => {
            setIsCalculatorOpen(true);
            setIsCalculatorMinimized(false);
          }}
        />
        {isCalculatorOpen && (
          <CalculatorPopup
            isOpen={isCalculatorOpen}
            onClose={() => {
              setIsCalculatorOpen(false);
              setIsCalculatorMinimized(false);
            }}
            isMinimized={isCalculatorMinimized}
            onMinimize={() => setIsCalculatorMinimized(true)}
            triggerRef={calculatorButtonRef}
          />
        )}
        <main
          className={`flex-1 relative bg-bg ${
            isFullBleedPage
              ? 'overflow-hidden'
              : 'overflow-y-scroll overflow-x-hidden scroll-smooth'
          }`}
        >
          {!isFullBleedPage && (
            <div className="absolute top-4 right-4 z-[45] flex flex-col items-end gap-2">
              <SyncIndicator variant="floating" />
            </div>
          )}
          {firestoreError && (
            <div className="sticky top-0 z-30 bg-red-600 text-white px-4 py-2 text-xs text-center font-medium">
              {firestoreError}
            </div>
          )}
          <div
            className={
              isFullBleedPage
                ? 'p-0 w-full h-full flex flex-col overflow-hidden'
                : 'p-4 pt-6 md:p-8 md:pt-8 w-full max-w-[1520px] mx-auto min-h-full flex flex-col'
            }
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className={`flex-1 flex flex-col ${
                  isFullBleedPage ? 'min-h-0 overflow-hidden' : ''
                }`}
              >
                <ErrorBoundary>{outlet}</ErrorBoundary>
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
    </div>
  );
};
