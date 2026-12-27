import { Icon } from '@/components/Icon/Icon';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/store/authStore';
import { useForgotPassword } from '@/features/auth/usePasswordReset';
import { PUBLIC_DEMO } from '@/features/auth/publicDemo';
import { API_BASE_URL } from '@/lib/apiConfig';
import { ApiStatusError } from '@/lib/apiError';
import { AuthActions, AuthFeedback, AuthForm } from './AuthFields';
import { AuthField } from '@/features/auth/AuthField';
import { emailIssue, nameIssue, newPasswordIssue } from '@/lib/authValidation';
import styles from './LoginCard.module.css';

export function LoginCard() {
  const { t } = useTranslation();
  const login = useAuthStore((s) => s.login);
  const loginError = useAuthStore((s) => s.loginError);
  const sessionNotice = useAuthStore((s) => s.sessionNotice);
  const [view, setView] = useState<'login' | 'forgot' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [checked, setChecked] = useState(false);
  const [showError, setShowError] = useState(false);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const emailError = emailIssue(email);
  const missingPassword = !password.trim();
  const submit = async () => {
    setChecked(true);
    setShowError(false);
    if (emailError || missingPassword) {
      (emailError ? emailInput : passwordInput).current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      setShowError(!(await login(email, password, rememberMe)));
    } finally {
      setSubmitting(false);
    }
  };

  const switchView = (next: typeof view) => {
    setChecked(false);
    setShowError(false);
    setPassword('');
    setView(next);
  };
  if (view === 'forgot') {
    return <ForgotPasswordView initialEmail={email} onBack={() => switchView('login')} />;
  }
  if (view === 'register') return <RegisterView onBack={() => switchView('login')} />;

  return (
    <AuthForm title={t('login.subtitle')} onSubmit={submit} busy={submitting}>
      <div className={styles.fields}>
        <AuthField
          type="email" name="email" autoComplete="username" label={t('login.email')}
          inputRef={emailInput} disabled={submitting} value={email}
          onChange={(v) => { setEmail(v); setShowError(false); }}
          error={checked && emailError ? t(emailError) : undefined}
        />
        <AuthField
          type="password" name="password" autoComplete="current-password" label={t('login.password')}
          inputRef={passwordInput} disabled={submitting} value={password}
          onChange={(v) => { setPassword(v); setShowError(false); }}
          error={checked && missingPassword ? t('login.passwordRequired') : undefined}
        />
      </div>

      <label className={styles.remember}>
        <input type="checkbox" checked={rememberMe} disabled={submitting} onChange={(e) => setRememberMe(e.target.checked)} />
        {t('login.rememberMe')}
      </label>

      <AuthFeedback
        notice={sessionNotice && t(sessionNotice === 'changed' ? 'login.sessionChanged' : 'login.sessionExpired')}
        error={showError && loginError ? t(loginError === 'rateLimited' ? 'login.rateLimited'
          : loginError === 'network' ? 'login.network'
            : loginError === 'server' ? 'login.unavailable' : 'login.error') : undefined}
      />

      <div className={styles.authLinks}>
        <button type="submit" className={styles.submit} disabled={submitting} aria-label={t(submitting ? 'login.pending' : 'login.logIn')}>
          <Icon name={submitting ? 'spinner' : 'arrowRight'} size={22} />
        </button>
        {API_BASE_URL && (
          <>
            <button type="button" className={styles.linkBtn} disabled={submitting} onClick={() => switchView('register')} aria-label={t('login.createAccount')}>
              <Icon name="personAdd" size={22} />
            </button>
            <button type="button" className={styles.linkBtn} disabled={submitting} onClick={() => switchView('forgot')} aria-label={t('login.forgotPassword')}>
              <Icon name="key" size={22} />
            </button>
          </>
        )}
      </div>

      {API_BASE_URL ? (
        import.meta.env.DEV && (
          <div className={styles.hint}>
            {t('login.hintDev', { account: PUBLIC_DEMO.email, password: PUBLIC_DEMO.password })}
          </div>
        )
      ) : (
        <div className={styles.hint}>{t('login.hintMock')}</div>
      )}
    </AuthForm>
  );
}

function ForgotPasswordView({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const { t } = useTranslation();
  const forgot = useForgotPassword();
  const [email, setEmail] = useState(initialEmail);
  const [checked, setChecked] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const issue = emailIssue(email);
  const submit = async () => {
    setChecked(true);
    if (issue) {
      input.current?.focus();
      return;
    }
    forgot.mutate(email);
  };

  return (
    <AuthForm title={t('login.forgotTitle')} onSubmit={forgot.isSuccess ? undefined : submit} busy={forgot.isPending}>
      {forgot.isSuccess ? (
        <>
          <div className={styles.success} role="status">{t('login.forgotSent')}</div>
          <button type="button" className={styles.submit} onClick={onBack} aria-label={t('login.backToLogin')}>
            <Icon name="arrowLeft" size={22} />
          </button>
        </>
      ) : (
        <>
          <div className={styles.subtitle}>{t('login.forgotSubtitle')}</div>
          <AuthField
            type="email" name="email" autoComplete="username" label={t('login.email')}
            inputRef={input} value={email} disabled={forgot.isPending}
            onChange={(v) => { setEmail(v); forgot.reset(); }}
            error={checked && issue ? t(issue) : undefined}
          />
          <AuthFeedback error={forgot.isError ? t(forgot.error instanceof ApiStatusError && forgot.error.status === 429
            ? 'login.rateLimited' : 'login.forgotError') : undefined} />
          <AuthActions back={onBack} busy={forgot.isPending}>
            <button type="submit" className={styles.submit} disabled={forgot.isPending} aria-label={t(forgot.isPending ? 'state.loading' : 'login.forgotSubmit')}>
              <Icon name={forgot.isPending ? 'spinner' : 'send'} size={22} />
            </button>
          </AuthActions>
        </>
      )}
    </AuthForm>
  );
}

function RegisterView({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  const register = useAuthStore((s) => s.register);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const nameError = nameIssue(displayName);
  const emailError = emailIssue(email, true);
  const passwordError = newPasswordIssue(password);
  const mismatch = confirm.length > 0 && password !== confirm;
  const canSubmit = !nameError && !emailError && !passwordError && password === confirm && !submitting;
  const submit = async () => {
    if (!canSubmit) return;
    setError(null);
    setSubmitting(true);
    const result = await register(displayName, email, password);
    setSubmitting(false);
    if (result === 'ok') return;
    if (result === 'conflict') setError('register.emailTaken');
    else if (result === 'rateLimited') setError('register.rateLimited');
    else setError('register.error');
  };

  return (
    <AuthForm title={t('register.title')} onSubmit={submit} busy={submitting}>
      <div className={styles.fields}>
        <AuthField
          type="text" name="displayName" autoComplete="name" label={t('register.displayName')}
          placeholder={t('register.displayNamePlaceholder')} disabled={submitting}
          error={displayName && nameError ? t(nameError) : undefined}
          value={displayName} onChange={(v) => { setDisplayName(v); setError(null); }}
        />
        <AuthField
          type="email" name="email" autoComplete="username" label={t('register.email')}
          value={email} onChange={(v) => { setEmail(v); setError(null); }}
          disabled={submitting} error={email && emailError ? t(emailError) : undefined}
        />
        <AuthField
          type="password" name="password" autoComplete="new-password" label={t('register.password')}
          value={password} onChange={(v) => { setPassword(v); setError(null); }}
          disabled={submitting} error={password && passwordError ? t(passwordError) : undefined}
        />
        <AuthField
          type="password" name="confirm" autoComplete="new-password" label={t('register.confirmPassword')}
          value={confirm} onChange={(v) => { setConfirm(v); setError(null); }}
          disabled={submitting} error={mismatch ? t('register.mismatch') : undefined}
        />
      </div>
      <AuthFeedback error={error && t(error)} />
      <AuthActions back={onBack} busy={submitting}>
        <button type="submit" className={styles.submit} disabled={!canSubmit} aria-label={t(submitting ? 'state.loading' : 'register.submit')}>
          <Icon name={submitting ? 'spinner' : 'check'} size={22} />
        </button>
      </AuthActions>
    </AuthForm>
  );
}
