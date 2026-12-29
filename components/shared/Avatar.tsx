
import React from 'react';

interface AvatarProps {
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

/** Initials tile. One quiet tone for everyone: identity comes from the name beside it, not a random colour. */
const Avatar: React.FC<AvatarProps> = ({ name, size = 'md' }) => {
  const getInitials = (nameStr: string) => {
    if (!nameStr) return '?';
    const words = nameStr.split(' ');
    if (words.length > 1) {
      return (words[0][0] + words[words.length - 1][0]).toUpperCase();
    }
    return (nameStr.substring(0, 2)).toUpperCase();
  };

  const sizeClasses = {
    sm: 'w-8 h-8 text-xs',
    md: 'w-12 h-12 text-base',
    lg: 'w-16 h-16 text-xl',
  };

  return (
    <div aria-hidden="true" className={`flex flex-shrink-0 items-center justify-center rounded-md bg-[var(--color-bg-tertiary)] font-mono font-medium text-text-secondary ${sizeClasses[size]}`}>
      {getInitials(name)}
    </div>
  );
};

export default Avatar;