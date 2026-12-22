"use client";

import { useState, type ComponentProps } from "react";
import { Link } from "@/i18n/navigation";

/**
 * A Link that preloads its page only once the visitor points at, touches or
 * tabs to it. A normal Link preloads as soon as it is on screen, which for
 * long lists (the ranking) meant ~76 requests for pages mostly never opened.
 */
export function HoverPrefetchLink(props: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [active, setActive] = useState(false);
  const activate = () => setActive(true);
  return (
    <Link
      {...props}
      prefetch={active ? null : false}
      onMouseEnter={activate}
      onTouchStart={activate}
      onFocus={activate}
    />
  );
}
