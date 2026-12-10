import {
  IconBrain,
  IconChartBar,
  IconCreditCard,
  IconKey,
  IconPlug,
  IconSettings,
  IconUser,
  IconUsersGroup,
} from "@tabler/icons-react";

export const settingsLinks = [
  { to: "/settings/account", label: "Account", icon: IconUser },
  { to: "/settings/preferences", label: "Preferences", icon: IconSettings },
  { to: "/settings/connections", label: "Connections", icon: IconPlug },
  { to: "/settings/compile-keys", label: "Compile keys", icon: IconKey },
  { to: "/settings/ai", label: "AI", icon: IconBrain },
  {
    to: "/settings/organizations",
    label: "Organizations",
    icon: IconUsersGroup,
  },
  { to: "/settings/billing", label: "Billing", icon: IconCreditCard },
  { to: "/settings/usage", label: "Usage", icon: IconChartBar },
] as const;
