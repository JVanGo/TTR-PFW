"use client";

import { useRouter } from "@/i18n/navigation";

interface Props {
  options: Array<{ label: string; href: string }>;
  selectedHref: string;
  ariaLabel: string;
  className: string;
}

/** The DTR range filter as a dropdown, for phones (see DtrRangePills). */
export function DtrRangeSelect({ options, selectedHref, ariaLabel, className }: Props) {
  const router = useRouter();
  return (
    // Uncontrolled, so the choice stays shown while the page loads; the key
    // resets it when the range changes some other way (e.g. the back button).
    <select
      key={selectedHref}
      defaultValue={selectedHref}
      onChange={(e) => router.push(e.target.value)}
      className={`border-input bg-background focus:ring-ring w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:ring-2 focus:outline-none ${className}`}
      aria-label={ariaLabel}
    >
      {options.map((o) => (
        <option key={o.href} value={o.href}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
