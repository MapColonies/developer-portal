import React, { type ComponentProps } from 'react';

// data-router-link marks a client-side (Docusaurus) link, so tests can tell it from a plain <a>
export default function Link({ to, ...props }: ComponentProps<'a'> & { to?: string }): JSX.Element {
  return <a href={to} data-router-link="" {...props} />;
}
