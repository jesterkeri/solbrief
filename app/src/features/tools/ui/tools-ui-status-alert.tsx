import { Notice } from '@/features/brief/ui/brief-ui'
import type { ToolsActionStatus } from '@/features/tools/ui/tools-ui-action-card'

export function ToolsUiStatusAlert({ description, status, title }: ToolsActionStatus) {
  return <Notice body={description} title={title} tone={status === 'danger' ? 'bad' : 'plain'} />
}
