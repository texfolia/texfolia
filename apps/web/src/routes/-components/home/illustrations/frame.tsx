import type { ReactNode } from "react";

import "./styles.css";

export function DiagramFrame({
  label,
  icon,
  children,
}: {
  label: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="bg-card text-card-foreground w-full max-w-89 overflow-hidden rounded-lg border">
      <div className="text-muted-foreground flex items-center gap-2 border-b px-3.5 py-2.5 text-xs font-medium [&_svg]:size-4">
        {icon}
        {label}
      </div>
      {children}
    </div>
  );
}
