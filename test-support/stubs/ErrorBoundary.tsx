import React, { type ReactNode } from 'react';

export default function ErrorBoundary({ children }: { children: ReactNode; fallback?: unknown }): JSX.Element {
  return <>{children}</>;
}
