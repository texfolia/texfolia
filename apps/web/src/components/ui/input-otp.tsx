import * as OTPInputPrimitive from "@ui-sdk/react/otp-input";
import { cn } from "cn";
import * as React from "react";

const REGEXP_ONLY_DIGITS = /^\d+$/;
const REGEXP_ONLY_CHARS = /^[a-zA-Z]+$/;
const REGEXP_ONLY_DIGITS_AND_CHARS = /^[a-zA-Z0-9]+$/;

function InputOTP({
  className,
  containerClassName,
  ...props
}: React.ComponentProps<typeof OTPInputPrimitive.OTPInput> & {
  containerClassName?: string;
}) {
  return (
    <OTPInputPrimitive.OTPInput
      className={cn(
        "flex items-center gap-2 has-disabled:opacity-64 data-disabled:opacity-64",
        containerClassName,
        className,
      )}
      {...props}
    />
  );
}

function InputOTPGroup({
  className,
  ...props
}: React.ComponentProps<typeof OTPInputPrimitive.OTPInputGroup>) {
  return (
    <OTPInputPrimitive.OTPInputGroup
      className={cn("flex items-center gap-2", className)}
      {...props}
    />
  );
}

function InputOTPSlot({
  className,
  ...props
}: React.ComponentProps<typeof OTPInputPrimitive.OTPInputSlot>) {
  return (
    <OTPInputPrimitive.OTPInputSlot
      className={cn(
        "border-input bg-background text-foreground ring-ring/24 aria-invalid:border-destructive/36 data-[active=true]:border-ring aria-invalid:data-[active=true]:border-destructive/64 aria-invalid:data-[active=true]:ring-destructive/16 dark:bg-input/32 relative flex size-9 min-w-0 items-center justify-center rounded-lg border text-base shadow-xs/5 transition-shadow outline-none not-dark:bg-clip-padding before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] not-data-[active=true]:not-aria-invalid:before:shadow-[0_1px_--theme(--color-black/4%)] aria-invalid:shadow-none data-[active=true]:z-10 data-[active=true]:shadow-none data-[active=true]:ring-[3px] sm:size-8 sm:text-sm dark:not-data-[active=true]:not-aria-invalid:before:shadow-[0_-1px_--theme(--color-white/6%)]",
        className,
      )}
      render={(slotProps, state) => (
        <div {...slotProps} data-active={state.active ? "true" : undefined} />
      )}
      {...props}
    >
      {(state) => (
        <>
          {state.char}
          {state.hasFakeCaret && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="bg-foreground h-4 w-px animate-pulse" />
            </div>
          )}
        </>
      )}
    </OTPInputPrimitive.OTPInputSlot>
  );
}

function InputOTPSeparator({
  ...props
}: React.ComponentProps<typeof OTPInputPrimitive.OTPInputSeparator>) {
  return (
    <OTPInputPrimitive.OTPInputSeparator
      className="bg-input h-0.5 w-3 rounded-full"
      {...props}
    />
  );
}

export {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
  InputOTPSeparator,
  REGEXP_ONLY_CHARS,
  REGEXP_ONLY_DIGITS,
  REGEXP_ONLY_DIGITS_AND_CHARS,
};
