import React, { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Components } from 'react-markdown';

function extractNodeText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractNodeText).join('');
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return '';
}

function extractCodeLanguage(node: React.ReactNode): string {
  const check = (item: React.ReactNode): string => {
    if (React.isValidElement<{ className?: string }>(item)) {
      const cls = item.props.className || '';
      const m = cls.match(/language-([a-z0-9_+-]+)/i);
      if (m?.[1]) return m[1];
    }
    return '';
  };
  if (Array.isArray(node)) {
    for (const child of node) {
      const lang = check(child);
      if (lang) return lang;
    }
    return '';
  }
  return check(node);
}

type MarkdownElementProps<T extends keyof React.JSX.IntrinsicElements> =
  React.ComponentPropsWithoutRef<T> & { node?: unknown };

const CodePreBlock: React.FC<MarkdownElementProps<'pre'>> = ({
  node: _node,
  children,
  ...rest
}) => {
  const [copied, setCopied] = useState(false);
  const rawText = useMemo(() => extractNodeText(children).replace(/\n$/, ''), [children]);
  const lang = useMemo(() => extractCodeLanguage(children), [children]);

  const handleCopy = () => {
    if (!rawText) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(rawText).then(() => {
        setCopied(true);
      }).catch(() => {
        setCopied(false);
      });
    }
  };

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(t);
  }, [copied]);

  return (
    <div className="cmd-code-block">
      <div className="cmd-code-bar">
        <span className="cmd-code-lang">{lang || 'Code'}</span>
        <button
          type="button"
          className="cmd-code-copy"
          onClick={handleCopy}
          aria-label={copied ? 'Copied code' : 'Copy code'}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="cmd-pre" {...rest}>
        {children}
      </pre>
    </div>
  );
};

const MARKDOWN_COMPONENTS: Components = {
  pre: CodePreBlock,
  table: ({ node: _node, children, ...props }: MarkdownElementProps<'table'>) => (
    <div className="cmd-table-wrap">
      <table {...props}>{children}</table>
    </div>
  ),
  a: ({ node: _node, href, children, ...props }: MarkdownElementProps<'a'>) => {
    if (!href || !href.trim()) {
      return <span>{children}</span>;
    }
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
        {children}
      </a>
    );
  },
};

const REMARK_PLUGINS = [remarkGfm];

export interface MarkdownContentProps {
  content: string;
  className?: string;
}

export const MarkdownContent: React.FC<MarkdownContentProps> = React.memo(
  ({ content, className }) => {
    if (!content) return null;
    return (
      <div className={className ? `cmd-prose ${className}` : 'cmd-prose'}>
        <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>
          {content}
        </ReactMarkdown>
      </div>
    );
  }
);

MarkdownContent.displayName = 'MarkdownContent';

/**
 * Splits Markdown at complete top-level block boundaries while preserving
 * fenced code blocks (``` / ~~~, including indented list fences), loose lists,
 * 4-space indented code blocks, reference links/footnotes, and GFM tables
 * atomically so streaming never slices mid-syntax or flickers the AST.
 */
export function splitMarkdownBlocks(markdown: string): string[] {
  const normalized = (markdown || '').replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');
  if (!normalized) return [];

  // Keep cross-block reference link definitions and GFM footnotes unified
  if (
    /^[ \t]{0,3}\[[^\]]+\]:\s/m.test(normalized) ||
    /^[ \t]{0,3}\[\^[^\]]+\]:/m.test(normalized)
  ) {
    return [normalized];
  }

  const lines = normalized.split('\n');
  const blocks: string[] = [];
  let current: string[] = [];
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;

  const flush = () => {
    const joined = current.join('\n').replace(/^\n+|\n+$/g, '');
    if (joined.trim()) blocks.push(joined);
    current = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (fenceChar) {
      current.push(line);
      const closeMatch = line.match(/^\s*(`{3,}|~{3,})\s*$/);
      if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }

    const openMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (openMatch) {
      const char = openMatch[1][0] as '`' | '~';
      const info = openMatch[2] || '';
      // CommonMark §4.5: backtick fence info strings cannot contain backticks
      if (char === '~' || !info.includes('`')) {
        if (current.length > 0 && current[current.length - 1].trim() !== '') {
          // Start a fresh block for a fenced code block if preceded by non-list prose
          const prev = current[current.length - 1];
          if (!/^\s*([-*+]|\d+\.)\s/.test(prev) && !/^(?: {2,}|\t)/.test(prev)) {
            flush();
          }
        }
        fenceChar = char;
        fenceLen = openMatch[1].length;
        current.push(line);
        continue;
      }
    }

    if (line.trim() === '') {
      if (current.length > 0) {
        // Peek ahead to next non-blank line so loose lists and indented blocks stay attached
        let nextNonBlank = '';
        for (let j = i + 1; j < lines.length; j += 1) {
          if (lines[j].trim() !== '') {
            nextNonBlank = lines[j];
            break;
          }
        }
        const inList = current.some((l) => /^\s*([-*+]|\d+\.)\s/.test(l));
        const isNextListOrIndented =
          /^(?: {2,}|\t)/.test(nextNonBlank) || /^\s*([-*+]|\d+\.)\s/.test(nextNonBlank);
        const isCurrentIndentedCode = current.every(
          (l) => l.trim() === '' || /^(?: {4,}|\t)/.test(l)
        );
        const isNextIndentedCode = /^(?: {4,}|\t)/.test(nextNonBlank);
        if ((inList && nextNonBlank && isNextListOrIndented) || (isCurrentIndentedCode && isNextIndentedCode)) {
          current.push(line);
          continue;
        }
        flush();
      }
      continue;
    }

    current.push(line);
  }

  flush();

  // Keep total blocks bounded so reveal stays crisp within <= 1.2s
  if (blocks.length > 14) {
    const head = blocks.slice(0, 13);
    const tail = blocks.slice(13).join('\n\n');
    return [...head, tail];
  }

  return blocks;
}

export interface StreamingMarkdownProps {
  content: string;
  animate: boolean;
  reducedMotion: boolean;
  onBlockRevealed?: () => void;
  className?: string;
}

export const StreamingMarkdown: React.FC<StreamingMarkdownProps> = ({
  content,
  animate,
  reducedMotion,
  onBlockRevealed,
  className,
}) => {
  const blocks = useMemo(() => splitMarkdownBlocks(content), [content]);
  const shouldStream = animate && !reducedMotion && blocks.length > 1;
  const [visibleCount, setVisibleCount] = useState<number>(() =>
    shouldStream ? 1 : blocks.length
  );
  const [settled, setSettled] = useState<boolean>(() => !shouldStream);

  useEffect(() => {
    if (!shouldStream) {
      setVisibleCount(blocks.length);
      setSettled(true);
      return;
    }
    setSettled(false);
    setVisibleCount(1);
  }, [content, shouldStream, blocks.length]);

  useEffect(() => {
    if (!shouldStream) return;
    if (visibleCount >= blocks.length) {
      const settleTimer = window.setTimeout(() => {
        setSettled(true);
      }, 220);
      return () => window.clearTimeout(settleTimer);
    }

    const remainingSteps = Math.max(1, blocks.length - 1);
    const stepMs = Math.max(60, Math.min(110, Math.floor(1100 / remainingSteps)));
    const timer = window.setTimeout(() => {
      setVisibleCount((cur) => Math.min(blocks.length, cur + 1));
    }, stepMs);
    return () => window.clearTimeout(timer);
  }, [shouldStream, visibleCount, blocks.length]);

  useEffect(() => {
    if (shouldStream && !settled && onBlockRevealed) {
      onBlockRevealed();
    }
  }, [shouldStream, settled, visibleCount, onBlockRevealed]);

  if (!shouldStream || settled) {
    if (animate && !reducedMotion && !shouldStream && blocks.length <= 1) {
      return (
        <div className="cmd-stream-block">
          <MarkdownContent content={content} className={className} />
        </div>
      );
    }
    return <MarkdownContent content={content} className={className} />;
  }

  return (
    <div className="cmd-streaming-turn">
      {blocks.slice(0, visibleCount).map((block, idx) => (
        <div key={idx} className="cmd-stream-block">
          <MarkdownContent content={block} className={className} />
        </div>
      ))}
    </div>
  );
};
