import React from 'react';

interface PrintSheetProps {
  children: React.ReactNode;
  landscape?: boolean;
  twoUp?: boolean;
  className?: string;
}

export const PrintSheet: React.FC<PrintSheetProps> = ({
  children,
  landscape = false,
  twoUp = false,
  className = '',
}) => {
  const modeClass = twoUp
    ? 'is-two-up-landscape'
    : landscape
    ? 'is-landscape'
    : '';

  return (
    <div className={`print-doc-page ${modeClass} ${className}`.trim()}>
      {children}
    </div>
  );
};
