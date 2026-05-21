import React from 'react';

interface PlaceholderViewProps {
  title: string;
}

const formatTitle = (raw: string): string =>
  raw
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

const PlaceholderView: React.FC<PlaceholderViewProps> = ({ title }) => {
  const pretty = formatTitle(title);
  return (
    <div className="min-h-full flex flex-col" style={{ background: 'var(--color-bg-primary)' }}>
      <div style={{ background: 'linear-gradient(135deg, #06111F 0%, #0D1F3C 60%, #1B2A4A 100%)', flexShrink: 0 }}>
        <div className="px-6 pt-5 pb-5">
          <p className="text-[10px] font-black tracking-[0.25em] uppercase mb-1" style={{ color: '#F28C28' }}>MODULE</p>
          <h1 className="text-4xl font-black text-white leading-none tracking-tight">{pretty}</h1>
          <p className="text-[12px] text-white/60 mt-2">This area is being prepared. Pick a module from the sidebar to continue.</p>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-8">
        <div className="panel rounded-2xl p-10 max-w-md w-full text-center" style={{ border: '1px solid var(--color-border)' }}>
          <div
            className="inline-flex items-center justify-center w-16 h-16 rounded-full mb-4"
            style={{ background: 'rgba(242,140,40,0.1)', color: '#F28C28' }}
          >
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          </div>
          <h2 className="text-lg font-bold" style={{ color: 'var(--color-text-primary)' }}>{pretty} is under construction</h2>
          <p className="text-sm mt-2" style={{ color: 'var(--color-text-secondary)' }}>
            This module is wired but not yet shipped. Use the sidebar to navigate to an active section, or contact your admin if you expected this to be live.
          </p>
          <div className="mt-6 flex items-center justify-center gap-2 text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
            <span className="w-2 h-2 rounded-full" style={{ background: '#F28C28' }} />
            <span>view key: <code className="font-mono">{title}</code></span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PlaceholderView;
