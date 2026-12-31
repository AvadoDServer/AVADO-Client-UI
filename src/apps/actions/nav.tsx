import type { SVGProps } from "react";
import { ValidatorsIcon } from "../../components/shell/icons";
import type { NavItem } from "../../components/shell/navItems";

const HelpIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.2a2.6 2.6 0 0 1 5 .8c0 1.8-2.5 2.2-2.5 3.8M12 17h.01" />
  </svg>
);

export const ACTIONS_NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Validators", icon: ValidatorsIcon },
  { to: "/help", label: "Help", icon: HelpIcon },
];
