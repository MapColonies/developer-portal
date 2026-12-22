import React from 'react';

export default function CodeBlock({ language, children }: { language?: string; children: string }): JSX.Element {
  return (
    <pre data-language={language}>
      <code>{children}</code>
    </pre>
  );
}
