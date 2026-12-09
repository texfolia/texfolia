import { sidebarWidthBounds } from "#/lib/workspace/workspace-layout";

import { ResizeHandle } from "./resize-handle";

export function SidebarResize({
  side,
  width,
  onPreview,
  onResize,
  label = `Resize ${side === "left" ? "agents" : "right"} sidebar`,
}: {
  label?: string;
  side: "left" | "right";
  width: number;
  onPreview?: (width: number) => void;
  onResize: (width: number) => void;
}) {
  return (
    <ResizeHandle
      label={label}
      grows={side === "left" ? "right" : "left"}
      size={width}
      bounds={sidebarWidthBounds}
      onPreview={onPreview}
      onResize={onResize}
      // Above the sidebars, which would cover half of its target.
      className="z-40 max-md:hidden"
    />
  );
}
