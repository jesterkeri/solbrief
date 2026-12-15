import { Notice } from '@/features/brief/ui/brief-ui'
import type { ToolsActionStatus } from '@/features/tools/ui/tools-ui-action-card'

export function ToolsUiStatusAlert({ description, inLink, status, title }: ToolsActionStatus & { inLink?: boolean }) {
  return <Notice body={description} inLink={inLink} title={title} tone={status === 'danger' ? 'bad' : 'plain'} />
}
