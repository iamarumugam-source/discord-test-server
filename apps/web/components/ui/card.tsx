import type { ComponentProps } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cn } from "@/lib/utils";

type CardPartProps = ComponentProps<"div"> & { asChild?: boolean };

export function Card({ asChild, className, ...props }: CardPartProps) {
  const Component = asChild ? Slot : "div";
  return <Component data-slot="card" className={cn("flex flex-col rounded-2xl border border-border bg-card text-foreground", className)} {...props} />;
}

export function CardHeader({ asChild, className, ...props }: CardPartProps) {
  const Component = asChild ? Slot : "div";
  return <Component data-slot="card-header" className={cn("grid gap-1.5 px-5 py-4", className)} {...props} />;
}

export function CardTitle({ asChild, className, ...props }: CardPartProps) {
  const Component = asChild ? Slot : "div";
  return <Component data-slot="card-title" className={cn("font-semibold leading-none", className)} {...props} />;
}

export function CardDescription({ asChild, className, ...props }: CardPartProps) {
  const Component = asChild ? Slot : "div";
  return <Component data-slot="card-description" className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

export function CardContent({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card-content" className={cn("px-5", className)} {...props} />;
}
