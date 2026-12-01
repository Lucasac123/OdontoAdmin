import React, { useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { motion } from 'motion/react';
import { Logo } from '../components/Logo';
import { useNavigate } from 'react-router-dom';
import { Loader2, Eye, EyeOff, AlertCircle } from 'lucide-react';

export const Login: React.FC = () => {
  const { signIn, signInWithEmail, signUpWithEmail, resetPassword, user, isSigningIn } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [name, setName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [birthDate, setBirthDate] = React.useState('');
  const [cro, setCro] = React.useState('');
  const [rememberMe, setRememberMe] = React.useState(true);
  const [isSignUp, setIsSignUp] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [formMessage, setFormMessage] = React.useState<{ text: string; type: 'error' | 'info' } | null>(null);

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

        {formMessage && (
          <div
            role="alert"
            className={`mb-4 px-3.5 py-2.5 rounded-lg border text-xs flex items-center gap-2 ${
              formMessage.type === 'error'
                ? 'bg-red-500/10 border-red-500/20 text-red-600 dark:text-red-400'
                : 'bg-accent/10 border-accent/20 text-accent'
            }`}
          >
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{formMessage.text}</span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setFormMessage(null);
            if (isSignUp) {
              if (password !== confirmPassword) {
                setFormMessage({ text: 'As senhas informadas não coincidem', type: 'error' });
                return;
              }
              signUpWithEmail(email, password, name, phone, birthDate, cro);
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
