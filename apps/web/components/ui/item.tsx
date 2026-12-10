import type { ComponentProps } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cn } from "@/lib/utils";

type ItemProps = ComponentProps<"div"> & { asChild?: boolean };

export function ItemGroup({ asChild, className, ...props }: ItemProps) {
  const Component = asChild ? Slot : "div";
  return <Component data-slot="item-group" className={cn("flex flex-col", className)} {...props} />;
}

export function Item({ asChild, className, ...props }: ItemProps) {
  const Component = asChild ? Slot : "div";
  return <Component data-slot="item" className={cn("flex min-w-0 items-start gap-3", className)} {...props} />;
}

export function ItemContent({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="item-content" className={cn("flex min-w-0 flex-1 flex-col gap-1", className)} {...props} />;
}

export function ItemTitle({ className, ...props }: ComponentProps<"span">) {
  return <span data-slot="item-title" className={cn("block text-sm font-medium", className)} {...props} />;
}

export function ItemDescription({ className, ...props }: ComponentProps<"span">) {
  return <span data-slot="item-description" className={cn("block text-xs text-muted-foreground", className)} {...props} />;
}
