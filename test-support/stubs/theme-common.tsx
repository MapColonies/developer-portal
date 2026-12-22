import React, { type ReactNode } from 'react';

export function useColorMode(): { colorMode: 'light' | 'dark'; setColorMode: () => void } {
  return { colorMode: 'light', setColorMode: () => undefined };
}

export function ColorModeProvider({ children }: { children: ReactNode }): JSX.Element {
  return <>{children}</>;
}
