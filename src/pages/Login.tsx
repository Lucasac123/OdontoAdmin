import React, { useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { motion } from 'motion/react';
import { Logo } from '../components/Logo';
import { useNavigate } from 'react-router-dom';
import { Loader2, Eye, EyeOff, AlertCircle, Copy, Check, ExternalLink, ChevronDown } from 'lucide-react';
import { firebaseProjectId } from '../firebase';
import { buildFirebaseAuthorizedDomainsUrl } from '../utils/logoUtils';
import { USER_GENDER_OPTIONS, UserGender } from '../utils/userGender';

export const Login: React.FC = () => {
  const { signIn, signInWithEmail, signUpWithEmail, resetPassword, user, isSigningIn, authError, clearAuthError } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [name, setName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [birthDate, setBirthDate] = React.useState('');
  const [cro, setCro] = React.useState('');
  const [gender, setGender] = React.useState<UserGender | ''>('');
  const [rememberMe, setRememberMe] = React.useState(true);
  const [isSignUp, setIsSignUp] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [formMessage, setFormMessage] = React.useState<{ text: string; type: 'error' | 'info' } | null>(null);
  const [copiedDomain, setCopiedDomain] = React.useState(false);

  const handleCopyDomain = async (domain: string) => {
    try {
      await navigator.clipboard.writeText(domain);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  useEffect(() => {
    if (user) {
      navigate('/');
    }
  }, [user, navigate]);

  const inputClass =
    'w-full h-10 px-3.5 rounded-lg border border-border-subtle bg-surface text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:ring-2 focus:ring-accent/15 outline-none transition-colors';

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg p-4">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="max-w-md w-full premium-card p-8"
      >
        <div className="flex flex-col items-center text-center mb-6">
          <Logo className="flex-col !gap-3" />
          <p className="text-sm text-text-secondary mt-3">
            Prontuário, agenda clínica e financeiro em um único ambiente
          </p>
        </div>

        {authError?.code === 'auth/unauthorized-domain' && authError.domain ? (
          <div
            role="alert"
            className="mb-4 p-3.5 rounded-xl border bg-amber-500/10 border-amber-500/25 text-amber-900 dark:text-amber-200 text-xs space-y-2.5"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" strokeWidth={1.75} />
              <div className="space-y-1 min-w-0">
                <p className="font-semibold">Domínio não autorizado no Firebase</p>
                <p className="text-[11px] leading-relaxed opacity-90">
                  Adicione o domínio abaixo em <strong>Authentication → Settings → Authorized domains</strong> no Console do Firebase para liberar o login com Google:
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 bg-surface/80 dark:bg-zinc-900/70 border border-amber-500/20 rounded-lg px-2.5 py-1.5">
              <code className="text-[11px] font-mono truncate flex-1 select-all">{authError.domain}</code>
              <button
                type="button"
                onClick={() => handleCopyDomain(authError.domain!)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-600 text-white text-[11px] font-medium hover:bg-amber-700 transition-colors shrink-0 cursor-pointer"
                aria-label="Copiar domínio"
              >
                {copiedDomain ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copiedDomain ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <a
              href={buildFirebaseAuthorizedDomainsUrl(firebaseProjectId)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:underline"
            >
              Abrir Authorized Domains no Console do Firebase
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        ) : (formMessage || authError) && (
          <div
            role="alert"
            className={`mb-4 px-3.5 py-2.5 rounded-lg border text-xs flex items-center gap-2 ${
              (formMessage?.type === 'info')
                ? 'bg-accent/10 border-accent/20 text-accent'
                : 'bg-red-500/10 border-red-500/20 text-red-600 dark:text-red-400'
            }`}
          >
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{formMessage?.text || authError?.message}</span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setFormMessage(null);
            clearAuthError();
            if (isSignUp) {
              if (password !== confirmPassword) {
                setFormMessage({ text: 'As senhas informadas não coincidem', type: 'error' });
                return;
              }
              signUpWithEmail(email, password, name, phone, birthDate, cro, gender);
            } else {
              signInWithEmail(email, password, rememberMe);
            }
          }}
          className="flex flex-col gap-3 mb-5"
        >
          {isSignUp && (
            <>
              <input
                type="text"
                placeholder="Nome completo"
                aria-label="Nome completo"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
                required
              />
              <div className="relative w-full">
                <select
                  aria-label="Gênero"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as UserGender | '')}
                  className={`${inputClass} appearance-none pr-9 cursor-pointer ${gender === '' ? 'text-text-muted' : ''}`}
                  required
                >
                  <option value="" disabled className="bg-surface text-text-muted">
                    Gênero
                  </option>
                  {USER_GENDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value} className="bg-surface text-text-primary">
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-text-muted pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
              </div>
              <input
                type="date"
                placeholder="Data de nascimento"
                aria-label="Data de nascimento"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className={inputClass}
                required
              />
              <input
                type="tel"
                placeholder="Celular"
                aria-label="Celular"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={inputClass}
                required
              />
              <input
                type="text"
                placeholder="CRO (opcional)"
                aria-label="CRO (opcional)"
                value={cro}
                onChange={(e) => setCro(e.target.value)}
                className={inputClass}
              />
            </>
          )}
          <input
            type="email"
            placeholder="E-mail"
            aria-label="E-mail"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (formMessage) setFormMessage(null);
              if (authError) clearAuthError();
            }}
            className={inputClass}
            required
          />
          <div className="flex flex-col gap-2 w-full">
            <div className="relative w-full">
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="Senha"
                aria-label="Senha"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (formMessage) setFormMessage(null);
                  if (authError) clearAuthError();
                }}
                className={`${inputClass} pr-10`}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary transition-colors"
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {showPassword ? (
                  <EyeOff className="w-[18px] h-[18px]" strokeWidth={1.5} />
                ) : (
                  <Eye className="w-[18px] h-[18px]" strokeWidth={1.5} />
                )}
              </button>
            </div>
            {isSignUp && (
              <div className="relative w-full mt-1">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  placeholder="Confirme a senha"
                  aria-label="Confirme a senha"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (formMessage) setFormMessage(null);
                  }}
                  className={`${inputClass} pr-10`}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary transition-colors"
                  aria-label={showConfirmPassword ? 'Ocultar confirmação de senha' : 'Mostrar confirmação de senha'}
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-[18px] h-[18px]" strokeWidth={1.5} />
                  ) : (
                    <Eye className="w-[18px] h-[18px]" strokeWidth={1.5} />
                  )}
                </button>
              </div>
            )}
            {!isSignUp && (
              <div className="flex items-center justify-between mt-1">
                <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-border-subtle text-accent focus:ring-accent bg-transparent"
                  />
                  Lembrar de mim
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (!email.trim()) {
                      setFormMessage({
                        text: 'Preencha o campo de e-mail para recuperar a senha',
                        type: 'info',
                      });
                      return;
                    }
                    setFormMessage(null);
                    resetPassword(email);
                  }}
                  className="text-xs text-accent hover:underline cursor-pointer"
                >
                  Esqueci minha senha
                </button>
              </div>
            )}
          </div>
          <button
            type="submit"
            disabled={isSigningIn}
            className="w-full h-10 flex items-center justify-center gap-2 bg-accent text-white px-4 rounded-lg text-sm font-medium hover:bg-accent-hover transition-colors disabled:opacity-50 cursor-pointer mt-1"
          >
            {isSigningIn ? (
              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
            ) : isSignUp ? (
              'Criar conta'
            ) : (
              'Entrar com e-mail'
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsSignUp(!isSignUp);
              setFormMessage(null);
            }}
            className="text-xs text-text-secondary hover:text-text-primary transition-colors text-center cursor-pointer"
          >
            {isSignUp ? 'Já tem uma conta? Entrar' : 'Não tem conta? Criar conta'}
          </button>
        </form>

        <div className="relative flex items-center py-2 mb-5">
          <div className="flex-grow border-t border-border-subtle" />
          <span className="shrink-0 mx-3 text-text-muted text-xs">ou continuar com</span>
          <div className="flex-grow border-t border-border-subtle" />
        </div>

        <button
          type="button"
          onClick={signIn}
          disabled={isSigningIn}
          className="w-full h-10 flex items-center justify-center gap-2.5 bg-surface-raised border border-border-subtle text-text-primary px-4 rounded-lg text-sm font-medium hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50 cursor-pointer"
        >
          {isSigningIn ? (
            <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
          ) : (
            <>
              <img
                src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg"
                alt="Google"
                className="w-4 h-4"
                referrerPolicy="no-referrer"
              />
              Google
            </>
          )}
        </button>
      </motion.div>
    </div>
  );
};

export default Login;
