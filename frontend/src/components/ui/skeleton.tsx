import type { ComponentProps } from 'react'
import { cn } from 'cn'

/**
 * A placeholder block in the shape of content that is still loading. Hidden
 * from screen readers: the view that shows it announces the loading itself.
 */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return <div aria-hidden="true" className={cn('animate-pulse rounded-sm bg-stand-high', className)} {...props} />
}
