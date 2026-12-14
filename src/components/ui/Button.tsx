import type { ButtonHTMLAttributes } from "react";

type ButtonVariant = "primary" | "secondary";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

// The app's two button treatments, styled as stickers: pill-shaped, a
// pastel fill with a slightly darker edge, and a gentle lift on hover (see
// .sticker-button in globals.css, which turns the lift off for reduced
// motion). The aqua fill is reserved for the one primary action per screen;
// everything else -- secondary actions AND destructive ones like Delete --
// uses the white sticker with a stitched (dashed) aqua edge. Exported
// separately from the component (not just used internally) so the few
// places that render a `<Link>` styled as a button -- which this component
// can't do, since it only ever renders a real <button> -- can reuse the
// exact same class strings instead of hand-copying them.
export const BUTTON_VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "sticker-button rounded-full border-2 border-accent-strong bg-accent text-accent-foreground shadow-[0_2px_0_var(--accent-strong)] hover:shadow-[0_3px_0_var(--accent-strong)] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong focus-visible:ring-offset-2 focus-visible:ring-offset-background",
  secondary:
    "sticker-button rounded-full border-2 border-dashed border-accent-strong bg-surface text-foreground-strong hover:bg-accent-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong focus-visible:ring-offset-2 focus-visible:ring-offset-background",
};

// Defaults to type="button" rather than the HTML default of "submit" --
// every current call site passes an explicit type anyway, so this only
// guards against a future button (e.g. a cancel/secondary action inside a
// form) accidentally submitting because its author forgot to set one.
export function Button({ type = "button", variant = "primary", className = "", ...props }: ButtonProps) {
  return (
    <button
      type={type}
      {...props}
      className={`px-4 py-2 text-sm font-bold disabled:opacity-50 ${BUTTON_VARIANT_CLASSES[variant]} ${className}`}
    />
  );
}
