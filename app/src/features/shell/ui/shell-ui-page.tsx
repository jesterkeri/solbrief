import type { PropsWithChildren } from 'react'

import { Screen } from '@/features/brief/ui/brief-ui'

// A page under a stack header, which already clears the status bar.
export function ShellUiPage({ children }: PropsWithChildren) {
  return <Screen contentStyle={{ paddingTop: 12 }}>{children}</Screen>
}
