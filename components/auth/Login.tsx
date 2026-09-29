import React, { useState } from 'react';
import { useAuth } from '../../src/contexts/AuthContext';

interface LoginProps {
  onLogin: (userName: string, password?: string) => boolean;
}

const Logo: React.FC<{ size?: 'sm' | 'md' }> = ({ size = 'md' }) => {
  const box = size === 'sm' ? 'w-10 h-10' : 'w-12 h-12';
  const icon = size === 'sm' ? 'w-5 h-5' : 'w-6 h-6';
  const text = size === 'sm' ? 'text-2xl' : 'text-3xl';
  return (
    <div className="flex items-center gap-3">
      <div
        className={`${box} rounded-xl flex items-center justify-center shadow-lg shadow-orange-500/20`}
        style={{ background: 'linear-gradient(135deg, #F28C28 0%, #E07820 100%)' }}
      >
        <svg className={`${icon} text-white`} viewBox="0 0 24 24" fill="none">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10c1.85 0 3.58-.5 5.07-1.38" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M8 12l3 3 8-8" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <h1 className={`${text} font-black text-white tracking-tight`}>
        Reco<span style={{ color: '#F28C28' }}>V</span>antage
      </h1>
    </div>
  );
};

const MailIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path strokeLinecap="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
  </svg>
);

const LockIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
  </svg>
);

const AiIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456zM16.894 20.567L16.5 21.75l-.394-1.183a2.25 2.25 0 00-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 001.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 001.423 1.423l1.183.394-1.183.394a2.25 2.25 0 00-1.423 1.423z" />
  </svg>
);

const ChartIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
  </svg>
);

const ShieldIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0112 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 011.043-3.296 3.746 3.746 0 013.296-1.043A3.746 3.746 0 0112 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 013.296 1.043 3.746 3.746 0 011.043 3.296A3.745 3.745 0 0121 12z" />
  </svg>
);

const WarningIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
  </svg>
);

interface FeatureCardProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
}

const FeatureCard: React.FC<FeatureCardProps> = ({ icon, title, subtitle }) => (
  <div className="flex items-center gap-4 p-4 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-sm">
    <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-white shrink-0">
      {icon}
    </div>
    <div className="min-w-0">
      <p className="font-semibold text-sm text-white truncate">{title}</p>
      <p className="text-xs text-blue-200/50 truncate">{subtitle}</p>
    </div>
  </div>
);

const Login: React.FC<LoginProps> = () => {
  const { login: apiLogin } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const result = await apiLogin(email, password);
    setLoading(false);
    if (result === true) return;
    if (typeof result === 'string') {
      setError(result);
    } else {
      setError('Invalid email or password.');
    }
  };

  return (
    <div className="min-h-screen flex" style={{ background: '#070E1A' }}>
      {/* Left panel — brand showcase */}
      <div
        className="hidden lg:flex lg:w-[55%] flex-col justify-between p-12 xl:p-16 relative overflow-hidden"
        style={{ background: 'linear-gradient(135deg, #0D1F3C 0%, #070E1A 100%)' }}
      >
        {/* Decorative orbs */}
        <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
          <div
            className="absolute -top-20 -left-20 w-96 h-96 rounded-full opacity-20"
            style={{ background: '#F28C28', filter: 'blur(120px)' }}
          />
          <div
            className="absolute top-1/3 -right-10 w-72 h-72 rounded-full opacity-[0.15]"
            style={{ background: '#2563EB', filter: 'blur(100px)' }}
          />
          <div
            className="absolute -bottom-10 left-1/3 w-64 h-64 rounded-full opacity-10"
            style={{ background: '#ffffff', filter: 'blur(80px)' }}
          />
        </div>

        {/* Dot-grid pattern */}
        <div
          className="absolute inset-0 pointer-events-none opacity-[0.03]"
          aria-hidden="true"
          style={{
            backgroundImage: 'radial-gradient(circle, #ffffff 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />

        {/* Top — logo */}
        <div className="relative z-10">
          <Logo />
          <p className="text-[11px] text-blue-200/40 uppercase tracking-[0.25em] mt-3 ml-[60px]">
            Private Limited
          </p>
        </div>

        {/* Middle — content */}
        <div className="relative z-10 flex-1 flex items-center -mt-12">
          <div className="space-y-8 w-full">
            <h2 className="text-5xl xl:text-6xl font-black text-white leading-[1.05] tracking-tight">
              Intelligent Debt
              <br />
              <span className="bg-clip-text text-transparent" style={{ backgroundImage: 'linear-gradient(120deg, #F28C28 0%, #ffb37a 100%)' }}>
                Recovery.
              </span>
            </h2>
            <p className="text-base text-blue-200/50 max-w-sm leading-relaxed">
              AI-powered case management for Gulf collection agencies. Real-time analytics. Automated workflows.
            </p>

            <div className="flex flex-col gap-3 max-w-md pt-2">
              <FeatureCard
                icon={<AiIcon className="w-5 h-5" />}
                title="14 AI Engines"
                subtitle="Zero external API calls"
              />
              <FeatureCard
                icon={<ChartIcon className="w-5 h-5" />}
                title="Real-time Analytics"
                subtitle="Portfolio intelligence"
              />
              <FeatureCard
                icon={<ShieldIcon className="w-5 h-5" />}
                title="Bank-grade Security"
                subtitle="Role-based access control"
              />
            </div>
          </div>
        </div>

        {/* Bottom — copyright */}
        <p className="relative z-10 text-blue-200/20 text-xs">
          &copy; {new Date().getFullYear()} RecoVantage Pvt Ltd. All rights reserved.
        </p>
      </div>

      {/* Right panel — login form */}
      <div className="w-full lg:w-[45%] flex items-center justify-center p-6 sm:p-8" style={{ background: '#F0F2F7' }}>
        <div className="w-full max-w-[420px]">
          {/* Mobile-only logo */}
          <div className="lg:hidden flex justify-center mb-8">
            <Logo size="sm" />
          </div>

          <div className="bg-white rounded-3xl shadow-2xl shadow-black/10 border border-gray-100/80 p-10">
            {/* Heading */}
            <div className="mb-8">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-orange-500 mb-3">
                Secure Access
              </p>
              <h2 className="text-2xl font-black text-gray-900 leading-tight">
                Welcome back
              </h2>
              <p className="text-sm text-gray-400 mt-1">
                Sign in to continue to your workspace
              </p>
            </div>

            <form onSubmit={handleLogin} className="space-y-5">
              {error && (
                <div
                  role="alert"
                  className="bg-red-50 border border-red-100 rounded-xl px-4 py-3 flex items-center gap-2"
                >
                  <WarningIcon className="w-4 h-4 text-red-500 shrink-0" />
                  <span className="text-sm text-red-600">{error}</span>
                </div>
              )}

              {/* Email */}
              <div className="space-y-1.5">
                <label htmlFor="login-email" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Email
                </label>
                <div className="relative">
                  <MailIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300 pointer-events-none" />
                  <input
                    id="login-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="pl-10 pr-4 py-3.5 w-full text-sm text-gray-900 bg-gray-50 border border-gray-200 rounded-xl placeholder-gray-300 focus:outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-400/10 transition-all duration-200"
                    placeholder="you@company.com"
                    autoComplete="email"
                    required
                  />
                </div>
              </div>

              {/* Password */}
              <div className="space-y-1.5">
                <label htmlFor="login-password" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Password
                </label>
                <div className="relative">
                  <LockIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300 pointer-events-none" />
                  <input
                    id="login-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-10 pr-4 py-3.5 w-full text-sm text-gray-900 bg-gray-50 border border-gray-200 rounded-xl placeholder-gray-300 focus:outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-400/10 transition-all duration-200"
                    placeholder="••••••••"
                    autoComplete="current-password"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-[#F28C28] to-[#E07820] hover:from-[#E07820] hover:to-[#C96C10] shadow-lg shadow-orange-500/25 hover:shadow-orange-500/40 transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400/40 focus-visible:ring-offset-2"
              >
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Signing in...
                  </span>
                ) : (
                  'Sign In'
                )}
              </button>
            </form>

            <p className="text-center text-xs text-gray-400 mt-6">
              Forgot your password? Contact your administrator.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;
