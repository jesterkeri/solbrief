import { Notice } from '@/features/brief/ui/brief-ui'

type WalletUiStatusAlertProps = {
  description: string
  status: 'danger' | 'success'
  title: string
}

export function WalletUiStatusAlert({ description, status, title }: WalletUiStatusAlertProps) {
  return <Notice body={description} title={title} tone={status === 'danger' ? 'bad' : 'plain'} />
}
