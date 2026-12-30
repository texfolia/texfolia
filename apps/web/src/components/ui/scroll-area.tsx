import {
  ScrollArea as ScrollAreaRoot,
  ScrollAreaCorner,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { cn } from "cn";
import * as React from "react";

function ScrollArea({
  className,
  children,
  ...props
}: React.ComponentProps<typeof ScrollAreaRoot>) {
  return (
    <ScrollAreaRoot
      className={cn("relative size-full min-h-0", className)}
      {...props}
    >
      <ScrollAreaViewport className="focus-visible:ring-ring focus-visible:ring-offset-background size-full overscroll-none rounded-[inherit] transition-shadow outline-none focus-visible:ring-2 focus-visible:ring-offset-1">
        {children}
      </ScrollAreaViewport>
      <ScrollBar />
      <ScrollAreaCorner />
    </ScrollAreaRoot>
  );
}

function ScrollBar({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<typeof ScrollAreaScrollbar>) {
  return (
    <ScrollAreaScrollbar
      orientation={orientation}
      className={cn(
        "m-1 flex touch-none opacity-0 transition-opacity delay-300 select-none data-horizontal:h-1.5 data-horizontal:flex-col data-vertical:w-1.5 data-visible:opacity-100 data-visible:delay-0 data-visible:duration-100",
        className,
      )}
      {...props}
    >
      <ScrollAreaThumb className="bg-foreground/20 relative flex-1 rounded-full" />
    </ScrollAreaScrollbar>
  );
}

export { ScrollArea, ScrollBar };
