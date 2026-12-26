import React, { useMemo } from 'react';

import { renderMarkdown } from './helpers/renderMarkdown';

interface MarkdownContentProps {
  text: string;
  className?: string;
}

/**
 * Renders markdown through the shared sanitized renderMarkdown pipeline using
 * the same markdown-content class system as the AI text chat messages.
 */
export const MarkdownContent = ({ text, className = '' }: MarkdownContentProps) => {
  const html = useMemo(() => renderMarkdown(text), [text]);
  return (
    <div
      dir="auto"
      className={`markdown-content text-suite-text dark:text-suite-text-dark${className ? ` ${className}` : ''}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};
