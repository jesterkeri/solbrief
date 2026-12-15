import { T } from '@/features/brief/ui/brief-ui'

// The title of a page inside a stack, in the design's headline font.
export function ShellUiHeaderTitle({ foregroundColor, title }: { foregroundColor: string; title: string }) {
  return (
    <T accessibilityRole="header" color={foregroundColor} f="display" size={26}>
      {title}
    </T>
  )
}
