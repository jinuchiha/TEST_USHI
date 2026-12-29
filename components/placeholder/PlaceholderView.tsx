import React from 'react';
import { PageHeader } from '../shared/PageHeader';

interface PlaceholderViewProps {
  title: string;
}

/** Shown when the router is handed a view name it does not know. */
const PlaceholderView: React.FC<PlaceholderViewProps> = ({ title }) => (
  <div className="min-h-full flex flex-col">
    <PageHeader eyebrow="Not found" title="This screen is not available" />
    <div className="flex-1 pt-5">
      <p className="max-w-prose text-sm leading-relaxed text-text-secondary">
        The screen you asked for could not be found. Choose another section from the sidebar. If you
        reached this from a link or a menu item, tell your administrator which one.
      </p>
      {title && (
        <p className="mt-3 text-[12px] text-text-tertiary">
          Requested screen: <code className="font-mono text-text-secondary">{title}</code>
        </p>
      )}
    </div>
  </div>
);

export default PlaceholderView;
