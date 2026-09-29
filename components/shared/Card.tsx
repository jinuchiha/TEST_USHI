import React from 'react';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  onClick?: () => void;
  isHoverable?: boolean;
}

const Card: React.FC<CardProps> = ({ children, className = '', style, onClick, isHoverable }) => {
  const baseClasses = "panel";
  const hoverClasses = isHoverable ? 'hover:border-primary transition-colors duration-300' : '';

  return (
    <div className={`${baseClasses} ${hoverClasses} ${className}`} style={style} onClick={onClick}>
      {children}
    </div>
  );
};

export default Card;